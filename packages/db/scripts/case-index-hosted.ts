/**
 * Loads the case index into the hosted database when no database password is to hand and the only way in is
 * `supabase db query --linked -f file.sql` (one statement of a few megabytes at a time).
 *
 * Two steps. `prepareCaseIndex` turns the bulk files into two files of COPY text lines (no database).
 * `pushCaseIndex` sends them as insert statements: one stream, a pause after each batch, a state file to resume
 * from, and a guard read before every statement. The guard is there because a fast load on 2026-12-27 grew the
 * write-ahead log to 3.4 GB on an 8 GB disk, and an earlier one left production read-only.
 *
 * Nothing here starts a program: the caller hands in `run`, which sends one statement and returns what came back.
 */
import {
  citationRow,
  CITATION_COLUMNS,
  CLUSTER_COLUMNS,
  clusterRow,
  columns,
  copyLine,
  DOCKET_COLUMNS,
  DocketCourts,
  parseCsv,
  readCopyLine,
  type CaseIndexFiles,
  type WorkFile,
} from "./case-index-lib";

// ---------------------------------------------------------------------------------------------
// Prepare

/** A file being written: `write` takes whole lines, `flush` waits until they are on disk. */
export type LineFile = Pick<WorkFile, "write" | "flush" | "close">;

/** A set of ids (case ids are small whole numbers), one bit each. */
export class IdSet {
  #bits = new Uint8Array(1 << 20);

  add(id: number): void {
    const byte = Math.floor(id / 8);
    if (byte >= this.#bits.length) {
      const grown = new Uint8Array(Math.max(byte + 1, this.#bits.length * 2));
      grown.set(this.#bits);
      this.#bits = grown;
    }
    this.#bits[byte]! |= 1 << (id % 8);
  }

  has(id: number): boolean {
    const byte = Math.floor(id / 8);
    return byte < this.#bits.length && (this.#bits[byte]! & (1 << (id % 8))) !== 0;
  }
}

export interface PrepareResult {
  cases: number;
  /** Citations of cases the index holds, before duplicates are removed (the caller sorts the file and drops them). */
  citations: number;
  /** Citations of cases the files do not hold, left out. */
  orphans: number;
  read: { clusters: number; dockets: number; citations: number };
}

/**
 * Writes the cases (`cluster_id, case_name, date_filed, court_id`) and the citations (`reporter_key, volume, page,
 * cluster_id, reporter`) as COPY text lines, the same rows `loadCaseIndex` writes. The citations come out unsorted
 * and may repeat.
 */
export async function prepareCaseIndex(
  files: CaseIndexFiles,
  work: WorkFile,
  out: { cases: LineFile; citations: LineFile },
  log: (line: string) => void = () => undefined,
): Promise<PrepareResult> {
  const courts = new DocketCourts();
  const held = new IdSet();

  log("Reading the cases (opinion clusters)...");
  const clusters = await parseCsv(
    files.clusters(),
    (h) => columns(h, CLUSTER_COLUMNS),
    (row) => {
      const c = clusterRow(row);
      if (!c) return;
      if (c.docketId !== null) courts.want(c.docketId);
      held.add(Number(c.id));
      work.write(copyLine([c.id, c.name, c.dateFiled, c.docketId === null ? null : String(c.docketId)]));
    },
    () => work.flush(),
  );
  await work.close();

  log(`Read ${clusters} cases. Reading their courts (dockets)...`);
  const dockets = await parseCsv(
    files.dockets(),
    (h) => columns(h, DOCKET_COLUMNS),
    ([id, court]) => {
      if (id && /^\d{1,15}$/.test(id) && court) courts.set(Number(id), court);
    },
  );

  log(`Read ${dockets} dockets. Writing the cases...`);
  let cases = 0;
  for await (const line of work.lines()) {
    if (!line) continue;
    const [id, name, dateFiled, docketId] = readCopyLine(line);
    out.cases.write(copyLine([id!, name ?? "", dateFiled ?? null, courts.courtOf(docketId == null ? null : Number(docketId))]));
    if (++cases % 5000 === 0) await out.cases.flush();
  }
  await out.cases.close();

  log(`Wrote ${cases} cases. Reading the citations...`);
  let kept = 0;
  let orphans = 0;
  const citations = await parseCsv(
    files.citations(),
    (h) => columns(h, CITATION_COLUMNS),
    (row) => {
      const c = citationRow(row);
      if (!c) return;
      if (!held.has(Number(c[3]))) {
        orphans++;
        return;
      }
      kept++;
      out.citations.write(copyLine(c));
    },
    () => out.citations.flush(),
  );
  await out.citations.close();

  log(`Done: ${cases} cases, ${kept} citations (${orphans} of cases the files do not hold were left out).`);
  return { cases, citations: kept, orphans, read: { clusters, dockets, citations } };
}

// ---------------------------------------------------------------------------------------------
// Batches

/** A table a prepared file goes into: its columns in the file's order, and which of them are whole numbers. */
export interface PushTable {
  /** The name in the state file. */
  key: "cases" | "citations";
  table: string;
  columns: readonly string[];
  numeric: readonly number[];
}

export const PUSH_TABLES: readonly PushTable[] = [
  { key: "cases", table: "public.case_index_cases", columns: ["cluster_id", "case_name", "date_filed", "court_id"], numeric: [0] },
  {
    key: "citations",
    table: "public.case_index_citations",
    columns: ["reporter_key", "volume", "page", "cluster_id", "reporter"],
    numeric: [3],
  },
];

/** The largest statement sent, in bytes: the way in refuses one much over 3 MB. */
export const DEFAULT_BATCH_BYTES = 2_400_000;

/**
 * One value as an SQL literal. Text is in single quotes with each quote doubled; a backslash stays as it is
 * (PostgreSQL's standard strings). A number must be a whole number, so no text ever reaches the statement bare.
 */
export function sqlLiteral(value: string | null, numeric = false): string {
  if (value === null) return "null";
  if (numeric) {
    if (!/^-?\d{1,18}$/.test(value)) throw new Error(`Not a whole number: ${JSON.stringify(value.slice(0, 40))}.`);
    return value;
  }
  if (value.includes("\0")) throw new Error("A value holds a NUL character, which the database cannot store.");
  return `'${value.replace(/'/g, "''")}'`;
}

/** One COPY text line as a row of an insert: `(1,'Doe v. Roe',null,'ca9')`. */
export function valuesRow(line: string, spec: PushTable): string {
  const values = readCopyLine(line);
  if (values.length !== spec.columns.length) {
    throw new Error(`A line for ${spec.table} has ${values.length} values, not ${spec.columns.length}.`);
  }
  return `(${values.map((v, i) => sqlLiteral(v, spec.numeric.includes(i))).join(",")})`;
}

export interface Batch {
  /** Its place in the file, from 0. The same file and size always cut the same batches. */
  index: number;
  rows: number;
  sql: string;
}

/**
 * Cuts a prepared file into insert statements of at most `maxBytes` each (a single row larger than that goes
 * alone). A row already there is skipped, so a batch sent twice does no harm.
 */
export async function* insertBatches(lines: AsyncIterable<string>, spec: PushTable, maxBytes = DEFAULT_BATCH_BYTES): AsyncIterable<Batch> {
  const head = `insert into ${spec.table} (${spec.columns.join(",")}) values\n`;
  const tail = "\non conflict do nothing";
  const fixed = Buffer.byteLength(head) + Buffer.byteLength(tail);
  let rows: string[] = [];
  let bytes = fixed;
  let index = 0;
  const cut = (): Batch => {
    const batch = { index: index++, rows: rows.length, sql: head + rows.join(",\n") + tail };
    rows = [];
    bytes = fixed;
    return batch;
  };
  for await (const line of lines) {
    if (!line) continue;
    const row = valuesRow(line, spec);
    const size = Buffer.byteLength(row) + 2;
    if (rows.length > 0 && bytes + size > maxBytes) yield cut();
    rows.push(row);
    bytes += size;
  }
  if (rows.length > 0) yield cut();
}

// ---------------------------------------------------------------------------------------------
// The guard

/** Database size plus write-ahead log, in bytes, and whether the database has gone read-only. */
export const GUARD_SQL =
  "select (pg_database_size(current_database()) + (select sum(size) from pg_ls_waldir()))::text as used, current_setting('default_transaction_read_only') as ro";

export const GB = 1_000_000_000;
/** The share of citation lines that may repeat an earlier line's key (the 2026-09-30 files: 1,213 of 18.1 million). */
export const CITATION_DUPLICATE_ALLOWANCE = 0.001;
export const DEFAULT_LIMIT_BYTES = 6 * GB;

/** What one guard reading said; null when the query failed or its answer could not be read. */
export interface GuardReading {
  usedBytes: number;
  readOnly: boolean;
}

/** One statement sent: the program's exit code (0 when it worked) and everything it printed. */
export interface RunResult {
  code: number;
  out: string;
}
export type RunSql = (sql: string) => Promise<RunResult>;

/** The value printed for `name` in a result (the CLI prints rows as JSON, a number bare or in quotes). */
function printed(out: string, name: string): string | undefined {
  return new RegExp(`"${name}"\\s*:\\s*"?([A-Za-z0-9]+)`).exec(out)?.[1];
}

/** Reads the guard query's answer; null when it failed or does not hold both values. */
export function readGuard(result: RunResult): GuardReading | null {
  if (result.code !== 0) return null;
  const used = printed(result.out, "used");
  const ro = printed(result.out, "ro");
  if (!used || !/^\d+$/.test(used) || (ro !== "on" && ro !== "off")) return null;
  return { usedBytes: Number(used), readOnly: ro === "on" };
}

/** A count's answer (`select count(*)::text as n`); null when it failed. */
export function readCount(result: RunResult): number | null {
  if (result.code !== 0) return null;
  const n = printed(result.out, "n");
  return n && /^\d+$/.test(n) ? Number(n) : null;
}

const gb = (bytes: number) => `${(bytes / GB).toFixed(2)} GB`;

/**
 * Whether the load may go on. `failures` is how many readings in a row failed before this one. Stops when the
 * database is read-only, when the size could not be read twice in a row, or when the size is over the limit.
 */
export function guardDecision(
  reading: GuardReading | null,
  failures: number,
  limitBytes: number,
): { stop: string | null; failures: number } {
  if (reading === null) {
    const now = failures + 1;
    return { stop: now >= 2 ? "The database's size could not be read twice in a row." : null, failures: now };
  }
  if (reading.readOnly) return { stop: "The database is read-only (default_transaction_read_only is on).", failures: 0 };
  if (reading.usedBytes > limitBytes) {
    return { stop: `The database and its write-ahead log use ${gb(reading.usedBytes)}, over the limit of ${gb(limitBytes)}.`, failures: 0 };
  }
  return { stop: null, failures: 0 };
}

// ---------------------------------------------------------------------------------------------
// State

/** What a push has done so far, kept in a file so a stopped push goes on where it was. */
export interface PushState {
  date: string;
  /** The batch size the counts below were cut with. */
  batchBytes: number;
  /** The snapshot row is deleted and the tables are empty. */
  emptied: boolean;
  /** Batches sent of each file, from its start. */
  sent: { cases: number; citations: number };
  /** The snapshot row is written: nothing is left to do. */
  finished: boolean;
}

export const newPushState = (date: string, batchBytes: number): PushState => ({
  date,
  batchBytes,
  emptied: false,
  sent: { cases: 0, citations: 0 },
  finished: false,
});

/** The state to go on from: the saved one when it is for this date and batch size, a new one when none is saved. */
export function resumeState(saved: string | null, date: string, batchBytes: number): PushState {
  if (saved === null) return newPushState(date, batchBytes);
  let s: Partial<PushState>;
  try {
    s = JSON.parse(saved) as Partial<PushState>;
  } catch {
    throw new Error("The state file cannot be read. Delete it to start the push again from an empty index.");
  }
  const count = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0;
  if (typeof s.emptied !== "boolean" || typeof s.finished !== "boolean" || !count(s.sent?.cases) || !count(s.sent?.citations)) {
    throw new Error("The state file is not a push's. Delete it to start the push again from an empty index.");
  }
  if (s.date !== date) throw new Error(`The state file is for snapshot ${String(s.date)}, not ${date}. Delete it to start again.`);
  if (s.batchBytes !== batchBytes) {
    throw new Error(`The state file's batches are ${String(s.batchBytes)} bytes, not ${batchBytes}: use the same size, or delete it to start again.`);
  }
  return { date, batchBytes, emptied: s.emptied, sent: { cases: s.sent.cases, citations: s.sent.citations }, finished: s.finished };
}

// ---------------------------------------------------------------------------------------------
// Push

/** Thrown when the push stops itself. The state file holds where it was; running it again goes on from there. */
export class PushStopped extends Error {}

export interface PushOptions {
  date: string;
  /** The saved state to go on from (`resumeState`). */
  state: PushState;
  /** The prepared file of each table, read from its start. */
  lines: (key: PushTable["key"]) => AsyncIterable<string>;
  run: RunSql;
  save: (state: PushState) => Promise<void> | void;
  sleep: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  /** The wait after each batch (default 25 s): time for the write-ahead log to be archived. */
  pauseMs?: number;
  limitBytes?: number;
  /** Tries of one statement before the push stops (default 5). */
  attempts?: number;
  /** The wait before the guard is read again after it failed once, and the first wait before a statement is retried. */
  retryMs?: number;
}

export const DEFAULT_PAUSE_MS = 25_000;

/**
 * Sends the prepared files to the hosted database, one statement at a time. The snapshot row is deleted first and
 * written last, with the counts read just before it (one count a statement), so the index answers nothing until
 * it is whole. Throws `PushStopped` when the guard says stop or a statement keeps failing.
 */
export async function pushCaseIndex(o: PushOptions): Promise<{ cases: number; citations: number }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date)) throw new Error("The snapshot date must be YYYY-MM-DD.");
  const log = o.log ?? (() => undefined);
  const pauseMs = o.pauseMs ?? DEFAULT_PAUSE_MS;
  const limitBytes = o.limitBytes ?? DEFAULT_LIMIT_BYTES;
  const attempts = o.attempts ?? 5;
  const retryMs = o.retryMs ?? 5000;
  const state = o.state;
  if (state.finished) throw new Error("This push is finished. Delete the state file to load the index again.");

  let lastUsed = 0;
  /** Reads the guard; returns only when the load may go on. */
  const guard = async (): Promise<void> => {
    let failures = 0;
    for (;;) {
      const reading = readGuard(await o.run(GUARD_SQL));
      const decision = guardDecision(reading, failures, limitBytes);
      if (decision.stop) throw new PushStopped(`Stopped: ${decision.stop} Nothing is lost: run the push again once the database is well.`);
      if (reading) {
        lastUsed = reading.usedBytes;
        return;
      }
      failures = decision.failures;
      await o.sleep(retryMs);
    }
  };

  /** Sends one statement after the guard allows it, again after a failure; returns what it printed. */
  const send = async (sql: string, what: string): Promise<RunResult> => {
    for (let attempt = 1; ; attempt++) {
      await guard();
      const result = await o.run(sql);
      if (result.code === 0) return result;
      if (attempt >= attempts) {
        throw new PushStopped(`Stopped: ${what} failed ${attempts} times: ${result.out.replace(/\s+/g, " ").trim().slice(-300)}`);
      }
      await o.sleep(attempt * retryMs);
    }
  };

  if (!state.emptied) {
    log("Emptying the index (the checks ask the live source until the push ends)...");
    await send("delete from public.case_index_snapshots", "deleting the snapshot row");
    await send("truncate public.case_index_cases, public.case_index_citations", "emptying the tables");
    state.emptied = true;
    await o.save(state);
  } else {
    // A push that stopped between writing the snapshot row and saving its state would leave the row there.
    await send("delete from public.case_index_snapshots", "deleting the snapshot row");
  }

  const fileRows: Record<string, number> = {};
  for (const spec of PUSH_TABLES) {
    const done = state.sent[spec.key];
    let rows = 0;
    let batches = 0;
    for await (const batch of insertBatches(o.lines(spec.key), spec, state.batchBytes)) {
      rows += batch.rows;
      batches++;
      if (batch.index < done) continue;
      await send(batch.sql, `batch ${batch.index} of ${spec.key}`);
      state.sent[spec.key] = batch.index + 1;
      await o.save(state);
      log(`${spec.key}: batch ${batch.index} sent, ${rows} rows so far; database and log ${gb(lastUsed)} before it.`);
      await o.sleep(pauseMs);
    }
    fileRows[spec.table] = rows;
    if (batches < done) throw new Error(`The ${spec.key} file has ${batches} batches, but the state file says ${done} were sent: it is not the file that push read.`);
  }

  // One count a statement: the database restarted after both were asked in one.
  const count = async (table: string): Promise<number> => {
    const n = readCount(await send(`select count(*)::text as n from ${table}`, `counting ${table}`));
    if (n === null) throw new PushStopped(`Stopped: the count of ${table} could not be read. Run the push again.`);
    return n;
  };
  const cases = await count("public.case_index_cases");
  const citations = await count("public.case_index_citations");
  if (cases === 0 || citations === 0) throw new PushStopped("Stopped: the index is empty after the push, so no snapshot row was written.");
  // The tables must hold what the files held: a state file can say batches were sent to tables emptied since.
  // Every case line is its own row; citation lines repeat a key now and then (about 1 in 15,000), so a little less.
  const short = (table: string, loaded: number, least: number) =>
    new PushStopped(
      `Stopped: ${table} holds ${loaded} rows, but the prepared file has ${fileRows[table] ?? 0} (at least ${least} expected), so no snapshot row was written. Delete the state file and push again.`,
    );
  const caseLines = fileRows["public.case_index_cases"] ?? 0;
  const citationLines = fileRows["public.case_index_citations"] ?? 0;
  if (cases !== caseLines) throw short("public.case_index_cases", cases, caseLines);
  const leastCitations = Math.floor(citationLines * (1 - CITATION_DUPLICATE_ALLOWANCE));
  if (citations > citationLines || citations < leastCitations) throw short("public.case_index_citations", citations, leastCitations);
  await send(
    `insert into public.case_index_snapshots (snapshot_date, cases, citations) values ('${o.date}', ${cases}, ${citations})`,
    "writing the snapshot row",
  );
  state.finished = true;
  await o.save(state);
  log(`Done: ${cases} cases, ${citations} citations, snapshot ${o.date}.`);
  return { cases, citations };
}
