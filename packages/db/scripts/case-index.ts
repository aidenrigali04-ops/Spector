/**
 * The owner's commands for the case index (CourtListener's quarterly bulk files in the firm database; migration
 * 20261227000100). Run from a terminal with the environment set. They print counts only, never a URL or key.
 *
 *   pnpm --filter @spector/db case-index download --dir <folder> [--date 2026-09-30]
 *   pnpm --filter @spector/db case-index load --dir <folder> [--date 2026-09-30]     needs CASE_INDEX_LOAD_CONFIRMED=yes
 *   pnpm --filter @spector/db case-index status
 *   pnpm --filter @spector/db case-index prepare --dir <folder> [--date 2026-09-30]
 *   pnpm --filter @spector/db case-index push --dir <folder> [--date 2026-09-30] [--pause-seconds 25] [--limit-gb 6]
 *                                                                                    needs CASE_INDEX_LOAD_CONFIRMED=yes
 *
 * download: fetches the citations, opinion-clusters and dockets files of that quarter (about 8 GB) with curl,
 * resuming a partial file. load: empties the index and loads it again from those files (needs bzip2 on PATH, or lbzip2 or pbzip2
 * to unpack on every core, and about 3 GB of room in the folder); the checks ask the live source while it runs. load and status need
 * SPECTOR_DATABASE_URL, a direct or session connection (COPY and a temporary table do not work through a
 * transaction pooler).
 *
 * prepare and push are the hosted load when there is no database password: prepare writes the rows to
 * <folder>/prepared-<date> (no database; needs sort), and push sends them through `supabase db query --linked`
 * (the Supabase CLI, signed in and linked), one statement at a time with a pause after each, stopping when the
 * database nears its disk limit. A stopped push goes on from its state file. See docs/runbooks/case-index.md.
 */
import { spawn, spawnSync } from "node:child_process";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { finished } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { hostedSql } from "../src/hosted";
import {
  DEFAULT_BATCH_BYTES,
  DEFAULT_LIMIT_BYTES,
  DEFAULT_PAUSE_MS,
  GB,
  prepareCaseIndex,
  pushCaseIndex,
  PushStopped,
  resumeState,
  type PushTable,
  type RunResult,
} from "./case-index-hosted";
import { loadCaseIndex, type CaseIndexSink, type WorkFile } from "./case-index-lib";

const BULK = "https://com-courtlistener-storage.s3-us-west-2.amazonaws.com/bulk-data";
const DEFAULT_DATE = "2026-09-30";
const KINDS = ["citations", "opinion-clusters", "dockets"] as const;
/** The advisory lock a load holds for its connection's life. */
const LOAD_LOCK = 2026122700;

const env = process.env;
const [command, ...args] = process.argv.slice(2);
const valueOf = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
function need(name: string): string {
  const v = env[name]?.trim();
  if (!v) throw new Error(`${name} is not set.`);
  return v;
}
function dateArg(): string {
  const date = valueOf("--date") ?? DEFAULT_DATE;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("--date must be YYYY-MM-DD, the date in the bulk files' names.");
  return date;
}
function dirArg(): string {
  const dir = valueOf("--dir");
  if (!dir) throw new Error("--dir <folder> is required: where the bulk files are kept.");
  mkdirSync(dir, { recursive: true });
  return dir;
}
const fileOf = (dir: string, kind: (typeof KINDS)[number], date: string) => join(dir, `${kind}-${date}.csv.bz2`);
/** A positive number given as `name`, else `fallback`. */
function numberArg(name: string, fallback: number): number {
  const raw = valueOf(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a number above 0.`);
  return n;
}
const preparedDir = (dir: string, date: string) => join(dir, `prepared-${date}`);
const preparedFile = (dir: string, date: string, key: PushTable["key"]) => join(preparedDir(dir, date), `${key}.tsv`);
/** The repository's root, where the Supabase CLI finds the linked project. */
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

function run(cmd: string, argv: string[], extraEnv: Record<string, string> = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, argv, { stdio: "inherit", env: { ...env, ...extraEnv } });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ended with code ${code}.`))));
  });
}

/**
 * The program that unpacks .bz2: lbzip2 or pbzip2 when installed (they use every core; unpacking is most of the
 * load's time), else bzip2.
 */
let chosenUnpacker: string | undefined;
function unpacker(): string {
  chosenUnpacker ??= ["lbzip2", "pbzip2"].find((cmd) => spawnSync(cmd, ["--version"], { stdio: "ignore" }).error === undefined) ?? "bzip2";
  return chosenUnpacker;
}

/** The unpacked text of a .bz2 file, as it is read. */
async function* unpacked(path: string): AsyncIterable<string> {
  if (!existsSync(path)) throw new Error(`${path} is missing: run "case-index download" first.`);
  const child = spawn(unpacker(), ["-dc", path], { stdio: ["ignore", "pipe", "inherit"] });
  const done = new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", resolve);
  });
  child.stdout.setEncoding("utf8");
  for await (const chunk of child.stdout) yield chunk as string;
  const code = await done;
  if (code !== 0) throw new Error(`${unpacker()} could not unpack ${path} (code ${code}).`);
}

function workFile(path: string): WorkFile {
  const out = createWriteStream(path, { encoding: "utf8" });
  let pending = "";
  let blocked = false;
  return {
    write(line) {
      pending += line;
    },
    async flush() {
      if (pending) {
        blocked = !out.write(pending);
        pending = "";
      }
      if (blocked) {
        await new Promise<void>((resolve) => out.once("drain", resolve));
        blocked = false;
      }
    },
    async close() {
      if (pending) out.write(pending);
      pending = "";
      out.end();
      await finished(out);
    },
    lines: () => createInterface({ input: createReadStream(path, { encoding: "utf8" }), crlfDelay: Infinity }),
  };
}

/** Sends one statement through the Supabase CLI to the linked project; never throws. */
function runLinked(file: string): (statement: string) => Promise<RunResult> {
  return (statement) => {
    writeFileSync(file, statement);
    return new Promise((resolve) => {
      const child = spawn("supabase", ["db", "query", "--linked", "-f", file], { cwd: REPO_ROOT, stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      child.stdout.on("data", (d) => (out += String(d)));
      child.stderr.on("data", (d) => (out += String(d)));
      child.on("error", (e) => resolve({ code: -1, out: String(e) }));
      child.on("exit", (code) => resolve({ code: code ?? -1, out }));
    });
  };
}

/** True while the process a lock file names is alive. */
function lockHeld(lock: string): boolean {
  if (!existsSync(lock)) return false;
  const pid = Number(readFileSync(lock, "utf8").trim());
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function sinkOver(sql: ReturnType<typeof hostedSql>): CaseIndexSink {
  return {
    async exec(statement) {
      await sql.unsafe(statement);
    },
    async copy(table, cols) {
      const stream = await sql.unsafe(`copy ${table} (${cols.join(", ")}) from stdin`).writable();
      let pending = "";
      let blocked = false;
      return {
        write(lines) {
          pending += lines;
        },
        async flush() {
          if (pending) {
            blocked = !stream.write(pending);
            pending = "";
          }
          if (blocked) {
            await new Promise<void>((resolve) => stream.once("drain", resolve));
            blocked = false;
          }
        },
        async close() {
          if (pending) stream.write(pending);
          pending = "";
          stream.end();
          await finished(stream);
        },
      };
    },
    async count(table) {
      const rows = await sql.unsafe(`select count(*)::text as n from ${table}`);
      return Number((rows[0] as unknown as { n: string }).n);
    },
  };
}

async function main(): Promise<void> {
  if (command === "download") {
    const dir = dirArg();
    const date = dateArg();
    for (const kind of KINDS) {
      console.log(`Downloading ${kind}-${date}.csv.bz2 ...`);
      await run("curl", ["--fail", "--location", "--continue-at", "-", "--output", fileOf(dir, kind, date), `${BULK}/${kind}-${date}.csv.bz2`]);
    }
    console.log("Downloaded.");
    return;
  }
  if (command === "prepare") {
    const dir = dirArg();
    const date = dateArg();
    const out = preparedDir(dir, date);
    mkdirSync(out, { recursive: true });
    const work = join(out, "cases.work.tsv");
    const unsorted = join(out, "citations.unsorted.tsv");
    const started = Date.now();
    await prepareCaseIndex(
      {
        citations: () => unpacked(fileOf(dir, "citations", date)),
        clusters: () => unpacked(fileOf(dir, "opinion-clusters", date)),
        dockets: () => unpacked(fileOf(dir, "dockets", date)),
      },
      workFile(work),
      { cases: workFile(preparedFile(dir, date, "cases")), citations: workFile(unsorted) },
      (line) => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${line}`),
    );
    // In key order and each once, so the primary key's index is written front to back.
    console.log("Sorting the citations...");
    await run("sort", ["-u", "-T", out, "-o", preparedFile(dir, date, "citations"), unsorted], { LC_ALL: "C" });
    rmSync(work, { force: true });
    rmSync(unsorted, { force: true });
    console.log(`Prepared in ${out}.`);
    return;
  }
  if (command === "push") {
    if (env.CASE_INDEX_LOAD_CONFIRMED !== "yes") {
      throw new Error('CASE_INDEX_LOAD_CONFIRMED is not "yes": push empties the hosted index and loads it again.');
    }
    const dir = dirArg();
    const date = dateArg();
    const pauseMs = numberArg("--pause-seconds", DEFAULT_PAUSE_MS / 1000) * 1000;
    const limitBytes = numberArg("--limit-gb", DEFAULT_LIMIT_BYTES / GB) * GB;
    const out = preparedDir(dir, date);
    for (const key of ["cases", "citations"] as const) {
      if (!existsSync(preparedFile(dir, date, key))) throw new Error(`${preparedFile(dir, date, key)} is missing: run "case-index prepare" first.`);
    }
    const stateFile = join(out, "push-state.json");
    const lock = join(out, "push.lock");
    // One push at a time: two at once filled the write-ahead log faster than it was archived.
    if (lockHeld(lock)) throw new Error("Another case-index push is running from this folder.");
    writeFileSync(lock, String(process.pid));
    const started = Date.now();
    try {
      await pushCaseIndex({
        date,
        state: resumeState(existsSync(stateFile) ? readFileSync(stateFile, "utf8") : null, date, DEFAULT_BATCH_BYTES),
        lines: (key) => createInterface({ input: createReadStream(preparedFile(dir, date, key), { encoding: "utf8" }), crlfDelay: Infinity }),
        run: runLinked(join(out, "push-statement.sql")),
        save(state) {
          // Written whole, then moved into place: a push stopped mid-write keeps its last state.
          writeFileSync(`${stateFile}.tmp`, JSON.stringify(state));
          renameSync(`${stateFile}.tmp`, stateFile);
        },
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        log: (line) => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${line}`),
        pauseMs,
        limitBytes,
      });
    } finally {
      rmSync(lock, { force: true });
      rmSync(join(out, "push-statement.sql"), { force: true });
    }
    return;
  }
  if (command === "status" || command === "load") {
    // One connection: the load's temporary table and its COPY must share it. It is never recycled: reading the
    // files takes over an hour before the first write, and a new connection would lose the lock and the
    // statement_timeout set below (a hosted database then cancels the COPY after two minutes).
    const sql = hostedSql(need("SPECTOR_DATABASE_URL"), { max: 1, idleTimeoutSeconds: 0, maxLifetimeSeconds: null });
    try {
      if (command === "status") {
        const rows = await sql.unsafe(
          "select snapshot_date::text as snapshot_date, cases::text as cases, citations::text as citations, loaded_at::text as loaded_at from public.case_index_snapshots",
        );
        const r = rows[0] as { snapshot_date: string; cases: string; citations: string; loaded_at: string } | undefined;
        console.log(r ? `Loaded: snapshot ${r.snapshot_date}, ${r.cases} cases, ${r.citations} citations, loaded ${r.loaded_at}.` : "Not loaded: the checks ask the live source for every citation.");
        return;
      }
      if (env.CASE_INDEX_LOAD_CONFIRMED !== "yes") {
        throw new Error('CASE_INDEX_LOAD_CONFIRMED is not "yes": load empties the index and loads it again.');
      }
      const dir = dirArg();
      const date = dateArg();
      const work = join(dir, `cases-${date}.work.tsv`);
      const started = Date.now();
      await sql.unsafe("set statement_timeout = 0");
      // One load at a time: a second would empty the tables under the first, which would then mark them loaded.
      const lock = await sql.unsafe(`select pg_try_advisory_lock(${LOAD_LOCK}) as held`);
      if ((lock[0] as unknown as { held: boolean }).held !== true) throw new Error("Another case-index load is running on this database.");
      await loadCaseIndex(
        {
          citations: () => unpacked(fileOf(dir, "citations", date)),
          clusters: () => unpacked(fileOf(dir, "opinion-clusters", date)),
          dockets: () => unpacked(fileOf(dir, "dockets", date)),
        },
        sinkOver(sql),
        workFile(work),
        date,
        (line) => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${line}`),
      );
      rmSync(work, { force: true });
      return;
    } finally {
      await sql.end({ timeout: 5 });
    }
  }
  throw new Error("Usage: case-index download|load|status|prepare|push (see the top of scripts/case-index.ts).");
}

main().catch((err: unknown) => {
  if (err instanceof PushStopped) console.error("The push stopped and can be resumed: run the same command again.");
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
