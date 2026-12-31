/**
 * The owner's commands for the opinion text store (CourtListener's bulk opinions file as plain text, and its
 * citation map; migration 20261229000100). The text is about 118 GB, so it lives in its own database, named by
 * SPECTOR_CASE_TEXT_DATABASE_URL (a direct or session connection: COPY, a temporary table and a session lock do
 * not work through a transaction pooler). They print counts only, never a URL or key.
 *
 *   pnpm --filter @spector/db case-text status
 *   pnpm --filter @spector/db case-text schema
 *   pnpm --filter @spector/db case-text load --dir <folder> [--date 2026-09-30] [--workers 2] [--limit-gb 140]
 *                                             [--max-slices n] [--restart]     needs CASE_TEXT_LOAD_CONFIRMED=yes
 *   pnpm --filter @spector/db case-text cites [--date 2026-09-30]              needs CASE_TEXT_LOAD_CONFIRMED=yes
 *   pnpm --filter @spector/db case-text finish [--date 2026-09-30]             needs CASE_TEXT_LOAD_CONFIRMED=yes
 *
 * schema: creates the case index and opinion text tables in that database when they are missing (it refuses the
 * firm database, which gets them from its migrations). Load the case index into it first, with
 * `case-index load` and SPECTOR_DATABASE_URL set to this database: the text search joins it for names and citations.
 *
 * load: reads the 55 GB file from CourtListener in slices, never keeping it: each slice is downloaded, unpacked
 * (bzip2recover and bzip2 on PATH), turned into plain text and sent. <folder> holds one slice a worker (about
 * 150 MB each). The database records each slice loaded, so a stopped load goes on when the same command is run
 * again; --restart empties the text first (needed for another date's file). It stops when the database passes
 * --limit-gb. The store stops answering as soon as a load starts.
 *
 * cites: after load, reads the citation map (0.5 GB packed, 78 million rows) straight from CourtListener, replaces
 * the map, and counts how often each case is cited.
 *
 * shared-cites: after cites, raises the count of a Supreme Court case whose United States Reports page a second
 * record shares (CourtListener's map leaves those citations out), from the text of the much-cited opinions. About
 * ten minutes. It starts from the map's own counts each time, so running it again gives the same counts.
 *
 * finish: builds the words index and writes the snapshot row; until then the store answers nothing. Unless every
 * slice and the citation map are loaded, the store then answers searches and reads only, never which opinions
 * cite a case (a trial with --max-slices ends this way).
 * See docs/runbooks/case-index.md.
 */
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { finished } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { hostedSql } from "../src/hosted";
import { databaseTarget, sameDatabase } from "../src/connection-url";
import { createInterface } from "node:readline";
import { BEGIN_CITES_SQL, BEGIN_TEXT_SQL, citeCopyLine, CITES_STAGE, COMPLETE_SQL, FINISH_CITES_SQL, finishTextSql, MERGE_SLICE_SQL, opinionCopyLine, OpinionRows, RESTART_TEXT_SQL, sliceDoneSql, slicesOf, STAGE, STAGE_COLUMNS, STAGE_SQL, SHARED_CITES_RESET_SQL, sharedCitesSql } from "./case-text-lib";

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
  { table: "case_index_opinions", file: "20261229000100_case_text.sql" },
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
// One connection each, never replaced: a replaced connection would lose the session's lock, its settings and its stage table.
const connect = () => hostedSql(need("SPECTOR_CASE_TEXT_DATABASE_URL"), { max: 1, idleTimeoutSeconds: 0, maxLifetimeSeconds: null });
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

/** A COPY into the database: `write` waits when the connection is behind, and every call throws once the COPY has failed. */
async function copyInto(sql: Sql, target: string): Promise<{ write(lines: string): Promise<void>; close(): Promise<void> }> {
  const stream = await sql.unsafe(`copy ${target} from stdin`).writable();
  let failed: Error | null = null;
  let waiting: (() => void) | null = null;
  const wake = () => {
    waiting?.();
    waiting = null;
  };
  stream.on("error", (err: Error) => {
    failed = err;
    wake();
  });
  stream.on("drain", wake);
  const check = () => {
    if (failed) throw new Error(`The database refused the rows: ${failed.message}`);
  };
  return {
    async write(lines) {
      check();
      if (!stream.write(lines)) await new Promise<void>((resolve) => (waiting = resolve));
      check();
    },
    async close() {
      check();
      stream.end();
      await finished(stream).catch((err: Error) => {
        failed ??= err;
      });
      check();
    },
  };
}

/**
 * One slice into the database over `sql`: download, recover its bzip2 blocks, unpack them in order into the
 * reader, COPY the opinions to the stage table, merge, and record the slice. Returns how many opinions it held.
 */
async function loadSlice(sql: Sql, url: string, slices: { from: number; to: number }[], n: number, date: string, work: string): Promise<number> {
  const slice = slices[n]!;
  const last = n === slices.length - 1;
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const packed = join(work, "slice.bin");
  // A stalled transfer is dropped after a minute under 50 KB/s and tried again, as any other failure is: one
  // bad minute on the network must not end a load that runs for a day.
  const patient = ["--retry", "10", "--retry-all-errors", "--retry-delay", "15", "--connect-timeout", "30", "--speed-limit", "50000", "--speed-time", "60"];
  if ((await run("curl", ["-sS", "--fail", ...patient, "-r", `${slice.from}-${slice.to}`, "-o", packed, url])) !== 0) {
    throw new Error(`Slice ${n} could not be downloaded.`);
  }
  if ((await run("bzip2recover", ["slice.bin"], work)) !== 0) throw new Error(`Slice ${n} could not be split into its bzip2 blocks.`);
  const blocks = readdirSync(work).filter((f) => f.startsWith("rec") && f.endsWith(".bz2")).sort();
  if (blocks.length === 0) throw new Error(`No bzip2 block in slice ${n}.`);

  await sql.unsafe(STAGE_SQL);
  await sql.unsafe(`truncate ${STAGE}`);
  const copy = await copyInto(sql, `${STAGE} (${STAGE_COLUMNS.join(", ")})`);
  const rows = new OpinionRows({ fromStart: n === 0 });
  for (const [i, block] of blocks.entries()) {
    const child = spawn("bzip2", ["-dc", join(work, block)], { stdio: ["ignore", "pipe", "ignore"] });
    const exit = new Promise<number>((resolve, reject) => {
      child.on("error", reject);
      child.on("exit", (code) => resolve(code ?? 1));
    });
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      const lines = rows.feed(chunk).map(opinionCopyLine).join("");
      if (lines) await copy.write(lines);
    }
    // A slice's last block is cut by the slice's end and cannot be unpacked whole; the next slice holds it.
    // The file's last slice ends where the file does, so there every block must unpack.
    if ((await exit) !== 0 && (last || i < blocks.length - 1)) throw new Error(`A bzip2 block in slice ${n} is damaged.`);
  }
  rows.end();
  await copy.close();
  // A slice drops the row it ends in and, in the first slice, the header: more than that is rows lost.
  if (rows.bad > 2) throw new Error(`Slice ${n}: ${rows.bad} rows could not be read (2 at most are expected). Nothing of it was kept.`);
  if (rows.rows === 0) throw new Error(`Slice ${n} held no opinion.`);
  await sql.unsafe(`${MERGE_SLICE_SQL};\n${sliceDoneSql(n, slices.length, date)}`);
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
    const slices = slicesOf(await fileSize(url), STEP, OVERLAP);
    // --max-slices: a trial that reads only the file's first slices. The file's slice count is still recorded,
    // so "finish" knows the load is partial.
    const upTo = Math.min(slices.length, Math.floor(numberArg("--max-slices", Number.MAX_SAFE_INTEGER)));
    const started = Date.now();
    const say = (line: string) => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${line}`);

    const control = connect();
    const pool: Sql[] = [];
    try {
      const lock = await control.unsafe(`select pg_try_advisory_lock(${LOAD_LOCK}) as held`);
      if ((lock[0] as unknown as { held: boolean }).held !== true) throw new Error("Another case-text load is running on this database.");
      await control.unsafe("set statement_timeout = 0");
      await control.unsafe(BEGIN_TEXT_SQL);
      if (args.includes("--restart")) await control.unsafe(RESTART_TEXT_SQL);
      // What the database says is loaded, never a file beside the loader: a database emptied or swapped starts over.
      const recorded = (await control.unsafe("select n, of, snapshot_date::text as date from public.case_index_text_slices")) as unknown as { n: number; of: number; date: string }[];
      if (recorded.some((r) => r.date !== date || Number(r.of) !== slices.length)) {
        throw new Error("The database holds slices of another file (another date or size). Run again with --restart to empty the text and load this one.");
      }
      const done = new Set<number>(recorded.map((r) => Number(r.n)));
      say(`${slices.length} slices in the file, ${done.size} already loaded, reading up to slice ${upTo}, ${workers} at a time.`);
      let next = 0;
      let opinions = 0;
      let stop: Error | null = null;
      const worker = async (k: number) => {
        const sql = connect();
        pool.push(sql);
        await sql.unsafe("set statement_timeout = 0");
        while (!stop) {
          while (next < upTo && done.has(next)) next += 1;
          const n = next++;
          if (n >= upTo) return;
          try {
            const size = await control.unsafe("select pg_database_size(current_database())::text as bytes");
            if (Number((size[0] as unknown as { bytes: string }).bytes) > limitBytes) throw new Error("The database is over --limit-gb: stopped. Free room or raise the limit, then run the same command again.");
            opinions += await loadSlice(sql, url, slices, n, date, join(dir, `worker-${k}`));
            done.add(n);
            if (done.size % 10 === 0 || done.size === slices.length) say(`${done.size} of ${slices.length} slices, ${opinions} opinions read this run.`);
          } catch (err) {
            stop = err as Error;
          }
        }
      };
      await Promise.all(Array.from({ length: workers }, (_, k) => worker(k)));
      if (stop) throw stop;
      say(done.size === slices.length ? 'Every slice is loaded. Next: "case-text cites", then "case-text finish".' : `${done.size} of ${slices.length} slices are loaded (a partial load). "case-text finish" will let the store search and read these, never answer which opinions cite a case.`);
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
      const copy = await copyInto(sql, `${CITES_STAGE} (cited_opinion_id, citing_opinion_id)`);
      // curl into bzip2: the file is never kept.
      const download = spawn("curl", ["-sS", "--fail", "--retry", "5", url], { stdio: ["ignore", "pipe", "inherit"] });
      const unpack = spawn("bzip2", ["-dc"], { stdio: ["pipe", "pipe", "inherit"] });
      download.stdout.pipe(unpack.stdin);
      const ended = Promise.all([download, unpack].map((c) => new Promise<number>((resolve, reject) => (c.on("error", reject), c.on("exit", (code) => resolve(code ?? 1))))));
      let rows = 0;
      let skipped = 0;
      let pending = "";
      for await (const line of createInterface({ input: unpack.stdout, crlfDelay: Infinity })) {
        const out = citeCopyLine(line);
        if (!out) {
          skipped += 1;
          continue;
        }
        pending += out;
        if (++rows % 5000 === 0) {
          await copy.write(pending);
          pending = "";
          if (rows % 10_000_000 === 0) console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${rows} rows read.`);
        }
      }
      if (pending) await copy.write(pending);
      await copy.close();
      // The header is one line; a file with many unreadable lines is not the file this was written for.
      if (skipped > 1000 || rows === 0) throw new Error(`The citation map could not be read: ${rows} rows, ${skipped} lines skipped.`);
      if ((await ended).some((code) => code !== 0)) throw new Error("The citation map could not be downloaded or unpacked whole; run the command again.");
      console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${rows} rows read (${skipped} lines skipped); writing the map and counting citations.`);
      await sql.unsafe(FINISH_CITES_SQL);
      console.log(`[${Math.round((Date.now() - started) / 1000)}s] Done. Run "case-text finish": the words index was dropped for the counts and must be built again.`);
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
      const date = dateArg();
      await sql.unsafe(finishTextSql(date));
      const whole = await sql.unsafe(`select ${COMPLETE_SQL(date)} as complete, (select cites::text from public.case_index_text_snapshots) as cites`);
      const r = whole[0] as unknown as { complete: boolean | null; cites: string };
      console.log(
        r.complete && Number(r.cites) > 0
          ? "The words index is built. The store answers searches, reads, and which opinions cite a case."
          : `The words index is built. The store answers searches and reads only: ${r.complete ? 'the citation map is not loaded (run "case-text cites", then finish again)' : "not every slice of the file is loaded"}.`,
      );
    } finally {
      await sql.end({ timeout: 5 });
    }
    return;
  }
  if (command === "shared-cites") {
    confirmed();
    const sql = connect();
    try {
      await sql.unsafe("set statement_timeout = 0");
      // From the map's own counts each time, so a second run reads the same citers as the first.
      await sql.unsafe(SHARED_CITES_RESET_SQL);
      const done = await sql.unsafe(sharedCitesSql());
      console.log(`Citation counts raised for ${done.count} opinions whose United States Reports page two cases share.`);
    } finally {
      await sql.end({ timeout: 5 });
    }
    return;
  }
  throw new Error("Usage: case-text status|schema|load|cites|shared-cites|finish (see the top of scripts/case-text.ts).");
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
