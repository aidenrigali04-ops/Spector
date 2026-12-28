/**
 * Builds the case index (`case_index_*`; migration 20261227000100) from CourtListener's quarterly bulk files:
 * citations, opinion clusters and dockets. The files are PostgreSQL CSV exports (UTF-8, a header row, every value
 * in double quotes with `\` as the escape, a NULL as an empty unquoted field) and are read as streams: the
 * dockets file alone is tens of gigabytes unpacked.
 *
 * Three passes: clusters (name, filing date and docket of each case, kept in a work file), dockets (the court of
 * each docket a case names), then the cases and the citations are copied in. The snapshot row is deleted first
 * and written last, so the index answers nothing while it is being loaded.
 */
import { caseIndexReporterKey } from "../src/stores/case-index";

// ---------------------------------------------------------------------------------------------
// CSV

const QUOTE = 34;
const BACKSLASH = 92;
const COMMA = 44;
const NEWLINE = 10;
const CARRIAGE_RETURN = 13;

const unescape = (s: string) => s.replace(/\\([\s\S])/g, "$1");

/**
 * Reads a PostgreSQL CSV export and calls `onRow` with the picked columns of each row after the header, in the
 * order `pick` named them; a NULL is `null`. Only picked values are copied out of the text. `afterChunk` is
 * awaited after each piece of input, so a writer can drain. Returns the number of rows.
 */
export async function parseCsv(
  chunks: AsyncIterable<string>,
  pick: (header: string[]) => number[],
  onRow: (values: (string | null)[]) => void,
  afterChunk?: () => Promise<void>,
): Promise<number> {
  let buf = "";
  let rows = 0;
  let slots: Int32Array | null = null;
  let width = 0;
  let headerSeen = false;
  const all: (string | null)[] = [];

  /** Parses the record at `start`; returns the offset after it, or -1 when the text ends inside it. */
  const record = (start: number, end: boolean): number => {
    const len = buf.length;
    let p = start;
    let col = 0;
    const out: (string | null)[] = headerSeen ? new Array<string | null>(width).fill(null) : all;
    if (!headerSeen) all.length = 0;
    for (;;) {
      let value: string | null = null;
      const slot = headerSeen ? (col < slots!.length ? slots![col]! : -1) : col;
      if (p < len && buf.charCodeAt(p) === QUOTE) {
        let i = p + 1;
        let escaped = false;
        for (;;) {
          if (i >= len) return -1;
          const c = buf.charCodeAt(i);
          if (c === BACKSLASH) {
            escaped = true;
            i += 2;
          } else if (c === QUOTE) break;
          else i++;
        }
        if (slot >= 0) {
          const raw = buf.slice(p + 1, i);
          value = escaped ? unescape(raw) : raw;
        }
        p = i + 1;
      } else {
        let i = p;
        while (i < len) {
          const c = buf.charCodeAt(i);
          if (c === COMMA || c === NEWLINE) break;
          i++;
        }
        if (i >= len && !end) return -1;
        // A line may end "\r\n": the "\r" is not part of the value, and one at the end of the text so far may be
        // the first half of a line end.
        const last = i > p && buf.charCodeAt(i - 1) === CARRIAGE_RETURN ? i - 1 : i;
        if (last < i && i >= len && !end) return -1;
        // An unquoted value is a NULL (empty) or, in the header row, a column name.
        if (slot >= 0 && last > p) value = buf.slice(p, last);
        p = i;
      }
      if (slot >= 0) out[slot] = value;
      col++;
      if (p >= len) {
        if (!end) return -1;
        break;
      }
      const c = buf.charCodeAt(p);
      if (c === COMMA) {
        p++;
        continue;
      }
      if (c === CARRIAGE_RETURN) {
        // "\r\n" after a quoted value; with the "\n" not here yet, wait for it.
        if (p + 1 >= len && !end) return -1;
        if (p + 1 < len && buf.charCodeAt(p + 1) === NEWLINE) p++;
      }
      p++;
      break;
    }
    if (!headerSeen) {
      headerSeen = true;
      const header = all.map((v) => v ?? "");
      const picked = pick(header);
      width = picked.length;
      slots = new Int32Array(header.length).fill(-1);
      picked.forEach((column, i) => {
        if (column < 0 || column >= header.length) throw new Error(`The file has no column ${column}.`);
        slots![column] = i;
      });
    } else {
      rows++;
      onRow(out);
    }
    return p;
  };

  const drain = (end: boolean) => {
    let start = 0;
    while (start < buf.length) {
      const next = record(start, end);
      if (next < 0) break;
      start = next;
    }
    buf = buf.slice(start);
  };

  for await (const chunk of chunks) {
    buf = buf.length ? buf + chunk : chunk;
    drain(false);
    if (afterChunk) await afterChunk();
  }
  drain(true);
  if (buf.length) throw new Error("The file ends inside a quoted value.");
  if (afterChunk) await afterChunk();
  return rows;
}

/** The positions of `names` in a header; a missing column is an error (the file's layout changed). */
export function columns(header: string[], names: readonly string[]): number[] {
  return names.map((name) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`The file has no "${name}" column: its layout has changed.`);
    return i;
  });
}

// ---------------------------------------------------------------------------------------------
// Rows

/** One value in PostgreSQL's COPY text format. */
export const copyValue = (v: string | null): string =>
  v === null ? "\\N" : v.replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");

export const copyLine = (values: (string | null)[]): string => `${values.map(copyValue).join("\t")}\n`;

/** Reads one COPY text line back (the work file, and tests). */
export function readCopyLine(line: string): (string | null)[] {
  return line.split("\t").map((v) =>
    v === "\\N" ? null : v.replace(/\\([\\tnr])/g, (_, c: string) => (c === "t" ? "\t" : c === "n" ? "\n" : c === "r" ? "\r" : "\\")),
  );
}

export const CITATION_COLUMNS = ["volume", "reporter", "page", "cluster_id"] as const;
export const CLUSTER_COLUMNS = ["id", "case_name", "case_name_short", "case_name_full", "date_filed", "docket_id"] as const;
export const DOCKET_COLUMNS = ["id", "court_id"] as const;

const MAX_NAME_CHARS = 500;
const isId = (v: string | null): v is string => v !== null && /^\d{1,15}$/.test(v);

/** A citations row as `[reporter_key, volume, page, cluster_id, reporter]`, or null when it cannot be looked up. */
export function citationRow([volume, reporter, page, clusterId]: (string | null)[]): string[] | null {
  const key = caseIndexReporterKey(reporter ?? "");
  const v = volume?.trim();
  const p = page?.trim();
  if (!key || !v || !p || !isId(clusterId ?? null)) return null;
  return [key, v, p, clusterId!, reporter!.trim()];
}

/** A cluster row as its id, name, filing date ("YYYY-MM-DD" or null) and docket id (or null); null when it has no id. */
export function clusterRow([id, name, short, full, dateFiled, docketId]: (string | null)[]): {
  id: string;
  name: string;
  dateFiled: string | null;
  docketId: number | null;
} | null {
  if (!isId(id ?? null)) return null;
  const caseName = (name?.trim() || short?.trim() || full?.trim() || "").replace(/\s+/g, " ").slice(0, MAX_NAME_CHARS);
  return {
    id: id!,
    name: caseName,
    dateFiled: dateFiled && /^\d{4}-\d{2}-\d{2}$/.test(dateFiled) ? dateFiled : null,
    docketId: isId(docketId ?? null) ? Number(docketId) : null,
  };
}

/** The court of each docket a case names: a set of wanted docket ids, then each one's court id. */
export class DocketCourts {
  #wanted = new Uint8Array(1 << 20);
  #court = new Uint16Array(0);
  readonly #names: string[] = [""];
  readonly #ids = new Map<string, number>([["", 0]]);
  #max = 0;

  want(docketId: number): void {
    const byte = docketId >>> 3;
    if (byte >= this.#wanted.length) {
      const grown = new Uint8Array(Math.max(byte + 1, this.#wanted.length * 2));
      grown.set(this.#wanted);
      this.#wanted = grown;
    }
    this.#wanted[byte]! |= 1 << (docketId & 7);
    if (docketId > this.#max) this.#max = docketId;
  }

  wanted(docketId: number): boolean {
    const byte = docketId >>> 3;
    return byte < this.#wanted.length && (this.#wanted[byte]! & (1 << (docketId & 7))) !== 0;
  }

  set(docketId: number, courtId: string): void {
    if (!this.wanted(docketId)) return;
    if (this.#court.length === 0) this.#court = new Uint16Array(this.#max + 1);
    let n = this.#ids.get(courtId);
    if (n === undefined) {
      n = this.#names.length;
      if (n > 0xffff) throw new Error("More courts than the index can number.");
      this.#names.push(courtId);
      this.#ids.set(courtId, n);
    }
    this.#court[docketId] = n;
  }

  /** The docket's court id, or "" when the dockets file did not name one. */
  courtOf(docketId: number | null): string {
    if (docketId === null || docketId >= this.#court.length) return "";
    return this.#names[this.#court[docketId]!] ?? "";
  }
}

// ---------------------------------------------------------------------------------------------
// The load

/** Where rows go: the hosted database through COPY, or a test's. */
export interface CaseIndexSink {
  exec(sql: string): Promise<void>;
  /** Opens a COPY into `table`; `write` takes whole lines, `flush` waits until they are sent. */
  copy(table: string, columns: readonly string[]): Promise<{ write(lines: string): void; flush(): Promise<void>; close(): Promise<void> }>;
  count(table: string): Promise<number>;
}

/** The work file between the clusters pass and the dockets pass: one case a line. */
export interface WorkFile {
  write(line: string): void;
  flush(): Promise<void>;
  close(): Promise<void>;
  lines(): AsyncIterable<string>;
}

export interface CaseIndexFiles {
  citations: () => AsyncIterable<string>;
  clusters: () => AsyncIterable<string>;
  dockets: () => AsyncIterable<string>;
}

export const STAGE_TABLE = "case_index_citations_stage";

/** The index on the citations' cases (the migration's), dropped for the load and built once at its end. */
const CLUSTER_INDEX = "case_index_citations_cluster_idx";

export const BEGIN_SQL = `
delete from public.case_index_snapshots;
truncate public.case_index_cases, public.case_index_citations;
drop index if exists public.${CLUSTER_INDEX};
drop table if exists ${STAGE_TABLE};
create temp table ${STAGE_TABLE} (reporter_key text, volume text, page text, cluster_id bigint, reporter text)`;

/**
 * Citations of cases the index holds, each once, inserted in primary-key order (so the key's index is written
 * front to back, not at random), then the index on their cases, built in one pass.
 */
export const FINISH_CITATIONS_SQL = `
insert into public.case_index_citations (reporter_key, volume, page, cluster_id, reporter)
select distinct on (s.reporter_key, s.volume, s.page, s.cluster_id) s.reporter_key, s.volume, s.page, s.cluster_id, s.reporter
from ${STAGE_TABLE} s
where exists (select 1 from public.case_index_cases k where k.cluster_id = s.cluster_id)
order by s.reporter_key, s.volume, s.page, s.cluster_id;
create index ${CLUSTER_INDEX} on public.case_index_citations (cluster_id)`;

export const snapshotSql = (date: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("The snapshot date must be YYYY-MM-DD.");
  return `insert into public.case_index_snapshots (snapshot_date, cases, citations)
select '${date}', (select count(*) from public.case_index_cases), (select count(*) from public.case_index_citations)`;
};

export interface LoadResult {
  cases: number;
  citations: number;
  /** Rows read from each file. */
  read: { clusters: number; dockets: number; citations: number };
}

/** Loads the index from the three files. `log` gets one line a step. */
export async function loadCaseIndex(
  files: CaseIndexFiles,
  sink: CaseIndexSink,
  work: WorkFile,
  snapshotDate: string,
  log: (line: string) => void = () => undefined,
): Promise<LoadResult> {
  snapshotSql(snapshotDate);
  const courts = new DocketCourts();

  log("Reading the cases (opinion clusters)...");
  const clusters = await parseCsv(
    files.clusters(),
    (h) => columns(h, CLUSTER_COLUMNS),
    (row) => {
      const c = clusterRow(row);
      if (!c) return;
      if (c.docketId !== null) courts.want(c.docketId);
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
      if (isId(id ?? null) && court) courts.set(Number(id), court);
    },
  );

  log(`Read ${dockets} dockets. Writing the index...`);
  await sink.exec(BEGIN_SQL);
  const cases = await sink.copy("public.case_index_cases", ["cluster_id", "case_name", "date_filed", "court_id"]);
  let pending = 0;
  for await (const line of work.lines()) {
    if (!line) continue;
    const [id, name, dateFiled, docketId] = readCopyLine(line);
    cases.write(copyLine([id!, name ?? "", dateFiled ?? null, courts.courtOf(docketId == null ? null : Number(docketId))]));
    if (++pending >= 5000) {
      pending = 0;
      await cases.flush();
    }
  }
  await cases.close();

  const stage = await sink.copy(STAGE_TABLE, ["reporter_key", "volume", "page", "cluster_id", "reporter"]);
  const citations = await parseCsv(
    files.citations(),
    (h) => columns(h, CITATION_COLUMNS),
    (row) => {
      const c = citationRow(row);
      if (c) stage.write(copyLine(c));
    },
    () => stage.flush(),
  );
  await stage.close();

  log(`Read ${citations} citations. Indexing them...`);
  await sink.exec(FINISH_CITATIONS_SQL);
  await sink.exec(`drop table ${STAGE_TABLE}`);
  await sink.exec("analyze public.case_index_cases; analyze public.case_index_citations");
  await sink.exec(snapshotSql(snapshotDate));
  const result = {
    cases: await sink.count("public.case_index_cases"),
    citations: await sink.count("public.case_index_citations"),
    read: { clusters, dockets, citations },
  };
  log(`Done: ${result.cases} cases, ${result.citations} citations, snapshot ${snapshotDate}.`);
  return result;
}
