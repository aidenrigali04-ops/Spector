/**
 * The owner's commands for the opinion text store (CourtListener's bulk opinions file as plain text; migration
 * 20261228000410). The text is about 118 GB, so it lives in its own database, named by
 * SPECTOR_CASE_TEXT_DATABASE_URL (a direct or session connection: COPY and a temporary table do not work through
 * a transaction pooler). They print counts only, never a URL or key.
 *
 *   pnpm --filter @spector/db case-text status
 *   pnpm --filter @spector/db case-text schema
 *   pnpm --filter @spector/db case-text load --dir <folder> [--date 2026-09-30] [--workers 2] [--limit-gb 140] [--max-slices n]
 *                                                                              needs CASE_TEXT_LOAD_CONFIRMED=yes
 *   pnpm --filter @spector/db case-text cites [--date 2026-09-30]              needs CASE_TEXT_LOAD_CONFIRMED=yes
 *   pnpm --filter @spector/db case-text finish [--date 2026-09-30]             needs CASE_TEXT_LOAD_CONFIRMED=yes
 *
 * schema: creates the case index and opinion text tables in that database when they are missing (it refuses the
 * firm database, which gets them from its migrations). Load the case index into it first, with
 * `case-index load` and SPECTOR_DATABASE_URL set to this database: the text search joins it for names and citations.
 *
 * load: reads the 55 GB file from CourtListener in slices, never keeping it: each slice is downloaded, unpacked
 * (bzip2recover and bzip2 on PATH), turned into plain text and sent. <folder> holds one slice a worker (about
 * 150 MB each) and a state file; a stopped load goes on from it when the same command is run again. It stops
 * when the database passes --limit-gb.
 *
 * cites: after load, reads the citation map (0.5 GB packed, 78 million rows) straight from CourtListener, replaces
 * the map, and counts how often each case is cited.
 *
 * finish: builds the words index and writes the snapshot row; until then the store answers nothing.
 * See docs/runbooks/case-index.md.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { finished } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { hostedSql } from "../src/hosted";
import { databaseTarget, sameDatabase } from "../src/connection-url";
import { createInterface } from "node:readline";
import { BEGIN_CITES_SQL, BEGIN_TEXT_SQL, citeCopyLine, CITES_STAGE, FINISH_CITES_SQL, finishTextSql, MERGE_SLICE_SQL, opinionCopyLine, OpinionRows, slicesOf, STAGE, STAGE_COLUMNS, STAGE_SQL } from "./case-text-lib";

const BULK = "https://com-courtlistener-storage.s3-us-west-2.amazonaws.com/bulk-data";
const DEFAULT_DATE = "2026-09-30";
const MB = 1 << 20;
/** A slice is this much of the packed file, read with this much more so a row cut at its end is whole in the next. */
const STEP = 64 * MB;
const OVERLAP = 8 * MB;
/** One load at a time on a database. */
const LOAD_LOCK = 20261228410;
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "supabase", "migrations");
const SCHEMA = [
  { table: "case_index_cases", file: "20261227000100_case_index.sql" },
  { table: "case_index_opinions", file: "20261228000410_case_text.sql" },
];

const env = process.env;
const [command, ...args] = process.argv.slice(2);
const valueOf = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
function need(name: string): string {
  const v = env[name]?.trim();
  if (!v) throw new Error(`${name} is not set.`);
  return v;
}
function numberArg(name: string, fallback: number): number {
  const raw = valueOf(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a number above 0.`);
  return n;
}
function dateArg(): string {
  const date = valueOf("--date") ?? DEFAULT_DATE;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("--date must be YYYY-MM-DD, the date in the bulk file's name.");
  return date;
}
function confirmed(): void {
  if (env.CASE_TEXT_LOAD_CONFIRMED !== "yes") throw new Error('CASE_TEXT_LOAD_CONFIRMED is not "yes".');
}
const connect = () => hostedSql(need("SPECTOR_CASE_TEXT_DATABASE_URL"), { max: 1, idleTimeoutSeconds: 0 });
type Sql = ReturnType<typeof hostedSql>;

/** Runs a program to its end; resolves with its exit code. */
function run(cmd: string, argv: string[], cwd?: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, argv, { stdio: "ignore", ...(cwd ? { cwd } : {}) });
    child.on("error", reject);
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

async function fileSize(url: string): Promise<number> {
  const res = await fetch(url, { method: "HEAD" });
  const size = Number(res.headers.get("content-length"));
  if (!res.ok || !Number.isFinite(size) || size <= 0) throw new Error(`The bulk file's size could not be read (HTTP ${res.status}).`);
  return size;
}

/**
 * One slice into the database over `sql`: download, recover its bzip2 blocks, unpack them in order into the
 * reader, COPY the opinions to the stage table, then merge. Returns how many opinions the slice held.
 */
async function loadSlice(sql: Sql, url: string, slice: { from: number; to: number }, first: boolean, work: string): Promise<number> {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const packed = join(work, "slice.bin");
  if ((await run("curl", ["-sS", "--fail", "--retry", "5", "-r", `${slice.from}-${slice.to}`, "-o", packed, url])) !== 0) {
    throw new Error(`The slice at byte ${slice.from} could not be downloaded.`);
  }
  await run("bzip2recover", ["slice.bin"], work);
  const blocks = readdirSync(work).filter((f) => f.startsWith("rec") && f.endsWith(".bz2")).sort();
  if (blocks.length === 0) throw new Error(`No bzip2 block in the slice at byte ${slice.from}.`);

  await sql.unsafe(STAGE_SQL);
  const copy = await sql.unsafe(`copy ${STAGE} (${STAGE_COLUMNS.join(", ")}) from stdin`).writable();
  const rows = new OpinionRows({ fromStart: first });
  for (const [i, block] of blocks.entries()) {
    const child = spawn("bzip2", ["-dc", join(work, block)], { stdio: ["ignore", "pipe", "ignore"] });
    const exit = new Promise<number>((resolve, reject) => {
      child.on("error", reject);
      child.on("exit", (code) => resolve(code ?? 1));
    });
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      const lines = rows.feed(chunk).map(opinionCopyLine).join("");
      if (lines && !copy.write(lines)) await new Promise<void>((resolve) => copy.once("drain", resolve));
    }
    // The last block is cut by the slice's end and cannot be unpacked whole; the next slice holds it.
    if ((await exit) !== 0 && i < blocks.length - 1) throw new Error(`A bzip2 block in the slice at byte ${slice.from} is damaged.`);
  }
  rows.end();
  copy.end();
  await finished(copy);
  await sql.unsafe(MERGE_SLICE_SQL);
  rmSync(work, { recursive: true, force: true });
  return rows.rows;
}

async function main(): Promise<void> {
  if (command === "status") {
    const sql = connect();
    try {
      const rows = await sql.unsafe(
        "select (select snapshot_date::text from public.case_index_text_snapshots) as snapshot, (select reltuples::bigint::text from pg_class where oid = 'public.case_index_opinions'::regclass) as about, pg_size_pretty(pg_database_size(current_database())) as size",
      );
      const r = rows[0] as unknown as { snapshot: string | null; about: string; size: string };
      console.log(r.snapshot ? `Loaded: snapshot ${r.snapshot}, about ${r.about} opinions, database ${r.size}.` : `Not loaded (about ${r.about} opinions so far, database ${r.size}): searches go to the live source.`);
    } finally {
      await sql.end({ timeout: 5 });
    }
    return;
  }
  if (command === "schema") {
    const url = need("SPECTOR_CASE_TEXT_DATABASE_URL");
    const firm = env.SPECTOR_DATABASE_URL?.trim();
    if (firm && sameDatabase(databaseTarget(url), databaseTarget(firm))) throw new Error("That is the firm database: it gets these tables from its migrations (pnpm db:push).");
    const sql = connect();
    try {
      for (const { table, file } of SCHEMA) {
        const there = await sql.unsafe(`select to_regclass('public.${table}') is not null as there`);
        if ((there[0] as unknown as { there: boolean }).there) {
          console.log(`${table}: already there.`);
          continue;
        }
        await sql.unsafe(readFileSync(join(MIGRATIONS, file), "utf8"));
        console.log(`${table}: created from ${file}.`);
      }
    } finally {
      await sql.end({ timeout: 5 });
    }
    return;
  }
  if (command === "load") {
    confirmed();
    const dir = valueOf("--dir");
    if (!dir) throw new Error("--dir <folder> is required: where a slice is kept while it is read.");
    mkdirSync(dir, { recursive: true });
    const date = dateArg();
    const workers = Math.min(8, Math.floor(numberArg("--workers", 2)));
    const limitBytes = numberArg("--limit-gb", 140) * 1024 * MB;
    const url = `${BULK}/opinions-${date}.csv.bz2`;
    // --max-slices: a trial run that reads only the file's first slices.
    const slices = slicesOf(await fileSize(url), STEP, OVERLAP).slice(0, Math.floor(numberArg("--max-slices", Number.MAX_SAFE_INTEGER)));
    const stateFile = join(dir, `case-text-${date}.state.json`);
    const done = new Set<number>(existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, "utf8")) as { done: number[] }).done : []);
    const started = Date.now();
    const say = (line: string) => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${line}`);

    const control = connect();
    const pool: Sql[] = [];
    try {
      const lock = await control.unsafe(`select pg_try_advisory_lock(${LOAD_LOCK}) as held`);
      if ((lock[0] as unknown as { held: boolean }).held !== true) throw new Error("Another case-text load is running on this database.");
      await control.unsafe("set statement_timeout = 0");
      if (done.size === 0) await control.unsafe(BEGIN_TEXT_SQL);
      say(`${slices.length} slices, ${done.size} already loaded, ${workers} at a time.`);
      let next = 0;
      let opinions = 0;
      let stop: Error | null = null;
      const worker = async (k: number) => {
        const sql = connect();
        pool.push(sql);
        await sql.unsafe("set statement_timeout = 0");
        while (!stop) {
          while (next < slices.length && done.has(next)) next += 1;
          const n = next++;
          if (n >= slices.length) return;
          try {
            const size = await control.unsafe("select pg_database_size(current_database())::text as bytes");
            if (Number((size[0] as unknown as { bytes: string }).bytes) > limitBytes) throw new Error("The database is over --limit-gb: stopped. Free room or raise the limit, then run the same command again.");
            opinions += await loadSlice(sql, url, slices[n]!, n === 0, join(dir, `worker-${k}`));
            done.add(n);
            writeFileSync(stateFile, JSON.stringify({ done: [...done].sort((a, b) => a - b) }));
            if (done.size % 10 === 0 || done.size === slices.length) say(`${done.size} of ${slices.length} slices, ${opinions} opinions read this run.`);
          } catch (err) {
            stop = err as Error;
          }
        }
      };
      await Promise.all(Array.from({ length: workers }, (_, k) => worker(k)));
      if (stop) throw stop;
      say('Every slice is loaded. Run "case-text finish" to build the words index and let the store answer.');
    } finally {
      await Promise.all([control, ...pool].map((s) => s.end({ timeout: 5 })));
    }
    return;
  }
  if (command === "cites") {
    confirmed();
    const url = `${BULK}/citation-map-${dateArg()}.csv.bz2`;
    const started = Date.now();
    const sql = connect();
    try {
      await sql.unsafe("set statement_timeout = 0");
      const lock = await sql.unsafe(`select pg_try_advisory_lock(${LOAD_LOCK}) as held`);
      if ((lock[0] as unknown as { held: boolean }).held !== true) throw new Error("Another case-text load is running on this database.");
      await sql.unsafe(BEGIN_CITES_SQL);
      const copy = await sql.unsafe(`copy ${CITES_STAGE} (cited_opinion_id, citing_opinion_id) from stdin`).writable();
      // curl into bzip2: the file is never kept.
      const download = spawn("curl", ["-sS", "--fail", "--retry", "5", url], { stdio: ["ignore", "pipe", "inherit"] });
      const unpack = spawn("bzip2", ["-dc"], { stdio: ["pipe", "pipe", "inherit"] });
      download.stdout.pipe(unpack.stdin);
      const ended = Promise.all([download, unpack].map((c) => new Promise<number>((resolve, reject) => (c.on("error", reject), c.on("exit", (code) => resolve(code ?? 1))))));
      let rows = 0;
      let pending = "";
      for await (const line of createInterface({ input: unpack.stdout, crlfDelay: Infinity })) {
        const out = citeCopyLine(line);
        if (!out) continue;
        pending += out;
        if (++rows % 5000 === 0) {
          if (!copy.write(pending)) await new Promise<void>((resolve) => copy.once("drain", resolve));
          pending = "";
          if (rows % 10_000_000 === 0) console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${rows} rows read.`);
        }
      }
      if (pending) copy.write(pending);
      copy.end();
      await finished(copy);
      if ((await ended).some((code) => code !== 0)) throw new Error("The citation map could not be downloaded or unpacked whole; run the command again.");
      console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${rows} rows read; writing the map and counting citations.`);
      await sql.unsafe(FINISH_CITES_SQL);
      console.log(`[${Math.round((Date.now() - started) / 1000)}s] Done. Run "case-text finish" so the store answers with the map.`);
    } finally {
      await sql.end({ timeout: 5 });
    }
    return;
  }
  if (command === "finish") {
    confirmed();
    const sql = connect();
    try {
      await sql.unsafe("set statement_timeout = 0");
      await sql.unsafe("set maintenance_work_mem = '1GB'").catch(() => undefined);
      await sql.unsafe(finishTextSql(dateArg()));
      console.log("The words index is built and the store answers.");
    } finally {
      await sql.end({ timeout: 5 });
    }
    return;
  }
  throw new Error("Usage: case-text status|schema|load|cites|finish (see the top of scripts/case-text.ts).");
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
