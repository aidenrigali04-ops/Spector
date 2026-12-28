import type { Queryable } from "../types";

/**
 * The case index in Postgres (`case_index_*`; migration 20261227000100): CourtListener's bulk files, loaded by
 * `pnpm --filter @spector/db case-index`. It implements `@spector/sources`' `CaseIndex` from outside (this
 * package does not depend on sources). Public case law only.
 *
 * One statement per look-up, however many citations. It answers only while the snapshot row exists (the loader
 * writes it last), and never fails a check: an index that is not loaded, or a database error, is `null`, and the
 * caller asks the live source instead.
 */

export interface CaseIndexCiteRow {
  reporter: string;
  volume: string;
  page: string;
}

export interface CaseIndexCaseRow {
  clusterId: number;
  caseName: string;
  dateFiled: string;
  courtId: string;
  citations: string[];
}

export interface CaseIndexSnapshot {
  snapshotDate: string;
  cases: number;
  citations: number;
  loadedAt: string;
}

/** The most citations one look-up statement takes; a longer list is asked in slices. */
export const CASE_INDEX_LOOKUP_BATCH = 500;

/** The key a reporter is stored under: lower case, letters and digits only (the same rule as sources'). */
export const caseIndexReporterKey = (reporter: string) => reporter.toLowerCase().replace(/[^a-z0-9]/g, "");

export const CASE_INDEX_LOOKUP_SQL = `
select s.loaded, m.n, m.cluster_id::text as cluster_id, m.case_name, m.date_filed, m.court_id, m.citations
from (select exists (select 1 from public.case_index_snapshots) as loaded) s
left join lateral (
  select a.n, c.cluster_id, k.case_name, coalesce(k.date_filed::text, '') as date_filed, k.court_id,
    (select coalesce(json_agg(x.volume || ' ' || x.reporter || ' ' || x.page order by x.reporter_key, x.volume, x.page), '[]'::json)::text
       from public.case_index_citations x where x.cluster_id = c.cluster_id) as citations
  from jsonb_to_recordset($1::jsonb) as a(n int, reporter_key text, volume text, page text)
  join public.case_index_citations c on c.reporter_key = a.reporter_key and c.volume = a.volume and c.page = a.page
  join public.case_index_cases k on k.cluster_id = c.cluster_id
) m on s.loaded
order by m.n, m.cluster_id`;

/**
 * Whether the index holds a reporter volume on both sides of a page: a case starting on a lower page, and a
 * case starting on a higher page filed over a year before the snapshot (so the volume was closed by then).
 */
export const CASE_INDEX_AROUND_SQL = `
select s.loaded, a.n,
  exists (select 1 from public.case_index_citations c
           where c.reporter_key = a.reporter_key and c.volume = a.volume
             and case when c.page ~ '^[0-9]{1,9}$' then c.page::int end < a.page) as before,
  exists (select 1 from public.case_index_citations c
            join public.case_index_cases k on k.cluster_id = c.cluster_id
           where c.reporter_key = a.reporter_key and c.volume = a.volume
             and case when c.page ~ '^[0-9]{1,9}$' then c.page::int end > a.page
             and k.date_filed < (select snapshot_date from public.case_index_snapshots) - 365) as after
from (select exists (select 1 from public.case_index_snapshots) as loaded) s
left join jsonb_to_recordset($1::jsonb) as a(n int, reporter_key text, volume text, page int) on s.loaded
order by a.n`;

interface AroundRow {
  loaded: boolean;
  n: number | null;
  before: boolean | null;
  after: boolean | null;
}

interface LookupRow {
  loaded: boolean;
  n: number | null;
  cluster_id: string | null;
  case_name: string | null;
  date_filed: string | null;
  court_id: string | null;
  citations: string | null;
}

export class PostgresCaseIndex {
  readonly #q: Queryable;

  constructor(q: Queryable) {
    this.#q = q;
  }

  async lookup(cites: readonly CaseIndexCiteRow[]): Promise<CaseIndexCaseRow[][] | null> {
    const out: CaseIndexCaseRow[][] = cites.map(() => []);
    try {
      for (let from = 0; from < cites.length || from === 0; from += CASE_INDEX_LOOKUP_BATCH) {
        const asked = cites.slice(from, from + CASE_INDEX_LOOKUP_BATCH).flatMap((c, i) => {
          const reporter_key = caseIndexReporterKey(c.reporter);
          const volume = c.volume.trim();
          const page = c.page.trim();
          return reporter_key && volume && page ? [{ n: from + i, reporter_key, volume, page }] : [];
        });
        const { rows } = await this.#q.query<LookupRow>(CASE_INDEX_LOOKUP_SQL, [JSON.stringify(asked)]);
        if (rows[0]?.loaded !== true) return null;
        for (const r of rows) {
          if (r.n === null || r.cluster_id === null) continue;
          out[r.n]?.push({
            clusterId: Number(r.cluster_id),
            caseName: r.case_name ?? "",
            dateFiled: r.date_filed ?? "",
            courtId: r.court_id ?? "",
            citations: JSON.parse(r.citations ?? "[]") as string[],
          });
        }
        if (cites.length === 0) break;
      }
      return out;
    } catch {
      return null;
    }
  }

  /**
   * For each citation: true when the index holds its volume on both sides of the page (see the statement). A
   * page that is not a whole number is false. Null when the index is not loaded or the database failed.
   */
  async holdsAround(cites: readonly CaseIndexCiteRow[]): Promise<boolean[] | null> {
    const out = cites.map(() => false);
    try {
      for (let from = 0; from < cites.length || from === 0; from += CASE_INDEX_LOOKUP_BATCH) {
        const asked = cites.slice(from, from + CASE_INDEX_LOOKUP_BATCH).flatMap((c, i) => {
          const reporter_key = caseIndexReporterKey(c.reporter);
          const volume = c.volume.trim();
          const page = c.page.trim();
          return reporter_key && volume && /^[0-9]{1,9}$/.test(page) ? [{ n: from + i, reporter_key, volume, page: Number(page) }] : [];
        });
        const { rows } = await this.#q.query<AroundRow>(CASE_INDEX_AROUND_SQL, [JSON.stringify(asked)]);
        if (rows[0]?.loaded !== true) return null;
        for (const r of rows) if (r.n !== null) out[r.n] = r.before === true && r.after === true;
        if (cites.length === 0) break;
      }
      return out;
    } catch {
      return null;
    }
  }

  /** What is loaded, or null when the index is empty, being reloaded, or unreadable. */
  async snapshot(): Promise<CaseIndexSnapshot | null> {
    try {
      const { rows } = await this.#q.query<{ snapshot_date: string; cases: string; citations: string; loaded_at: string }>(
        "select snapshot_date::text as snapshot_date, cases::text as cases, citations::text as citations, loaded_at::text as loaded_at from public.case_index_snapshots",
      );
      const r = rows[0];
      return r ? { snapshotDate: r.snapshot_date, cases: Number(r.cases), citations: Number(r.citations), loadedAt: r.loaded_at } : null;
    } catch {
      return null;
    }
  }
}
