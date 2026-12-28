import type { Queryable } from "../types";

/**
 * Opinion text in Postgres (`case_index_opinions`; migration 20261228000410): CourtListener's bulk opinions file
 * as plain text, beside the case index it joins for names and citations. Public case law only.
 *
 * It answers only while its snapshot row exists (the loader writes it last), and never fails a caller: a store
 * that is not loaded, or a database error, is `null`, and the caller asks the live source instead.
 */

/** The expression the words index is built on; a search that writes it any other way cannot use the index. */
const WORDS = "to_tsvector('english', left(o.body, 500000))";

/** The most matches a search weighs: the most cited ones, picked from the table's small rows. */
export const CASE_TEXT_CANDIDATES = 200;
/** The most cases one search returns. */
export const CASE_TEXT_MAX_RESULTS = 20;

export interface CaseTextHit {
  clusterId: number;
  caseName: string;
  /** "YYYY-MM-DD", or "". */
  dateFiled: string;
  courtId: string;
  /** Every citation the case index holds for the case, as "volume reporter page"; never empty. */
  citations: string[];
  /** How many later opinions cite the case. */
  citeCount: number;
  /** The words of the opinion around the search's terms. */
  snippet: string;
}

export interface CaseTextSnapshot {
  snapshotDate: string;
  opinions: number;
  loadedAt: string;
}

/**
 * A search in two steps, so no step reads more text than it must.
 *
 * `hits`: every opinion holding all of the query's words, straight from the words index (phrases are loosened
 * to their words here, because a phrase would make Postgres re-read each match's text; a query that leaves
 * words out is used as written, since loosening a phrase it leaves out would drop matches), keeping the
 * CASE_TEXT_CANDIDATES most cited. `scored`: only those are read, checked against the query as written
 * (phrases included) and scored by how closely the words sit, weighted by how often the case is cited.
 * A case with no citation in the case index cannot be cited and is left out.
 */
export const CASE_TEXT_SEARCH_SQL = `
with s as (select exists (select 1 from public.case_index_text_snapshots) as loaded),
q as (
  select w.phrased, case when numnode(w.phrased) = 0 or w.phrased::text like '%!%' then w.phrased
                         else regexp_replace(w.phrased::text, '<[0-9-]+>', '&', 'g')::tsquery end as words
  from (select websearch_to_tsquery('english', $1) as phrased) w
),
hits as materialized (
  select o.opinion_id
  from public.case_index_opinions o, q, s
  where s.loaded and numnode(q.words) > 0 and ${WORDS} @@ q.words
    and ($2::text[] is null or o.court_id = any($2::text[]))
  order by o.cite_count desc, o.opinion_id desc
  limit ${CASE_TEXT_CANDIDATES}
),
scored as (
  select distinct on (o.cluster_id) o.cluster_id, o.opinion_id, o.cite_count, o.court_id, o.date_filed,
    ts_rank_cd(${WORDS}, q.phrased, 1) * ln(o.cite_count + 2) as score
  from hits h join public.case_index_opinions o on o.opinion_id = h.opinion_id, q
  where ${WORDS} @@ q.phrased
  order by o.cluster_id, score desc, o.opinion_id
),
top as (
  select c.*, k.case_name,
    (select json_agg(x.volume || ' ' || x.reporter || ' ' || x.page order by x.reporter_key, x.volume, x.page)::text
       from public.case_index_citations x where x.cluster_id = c.cluster_id) as citations
  from scored c join public.case_index_cases k on k.cluster_id = c.cluster_id
  where exists (select 1 from public.case_index_citations x where x.cluster_id = c.cluster_id)
  order by c.score desc, c.cluster_id
  limit $3
)
select s.loaded, t.cluster_id::text as cluster_id, t.case_name, coalesce(t.date_filed::text, '') as date_filed,
  t.court_id, t.cite_count, t.citations,
  (select ts_headline('english', left(o.body, 500000), q.phrased,
            'MaxFragments=2, MaxWords=45, MinWords=15, StartSel="", StopSel="", FragmentDelimiter=" ... "')
     from public.case_index_opinions o, q where o.opinion_id = t.opinion_id) as snippet
from s left join top t on s.loaded
order by t.score desc nulls last, t.cluster_id`;

/** A case's opinions, lead first (the kinds sort that way), then in CourtListener's order. */
export const CASE_TEXT_READ_SQL = `
select s.loaded, o.body
from (select exists (select 1 from public.case_index_text_snapshots) as loaded) s
left join public.case_index_opinions o on s.loaded and o.cluster_id = $1
order by o.kind, o.opinion_id`;

interface SearchRow {
  loaded: boolean;
  cluster_id: string | null;
  case_name: string | null;
  date_filed: string | null;
  court_id: string | null;
  cite_count: number | null;
  citations: string | null;
  snippet: string | null;
}

export class PostgresCaseText {
  readonly #q: Queryable;

  constructor(q: Queryable) {
    this.#q = q;
  }

  /**
   * The cases whose opinions hold the query's words, best first: an empty list when none does. The query is
   * read as a web search is (quoted phrases, `or`, a leading `-` to leave a word out). `courts` keeps the
   * search to those CourtListener court ids. Null when the store cannot answer at all.
   */
  async search(q: { query: string; courts?: readonly string[]; limit?: number }): Promise<CaseTextHit[] | null> {
    const limit = Math.max(1, Math.min(q.limit ?? 6, CASE_TEXT_MAX_RESULTS));
    const courts = q.courts && q.courts.length > 0 ? [...q.courts] : null;
    try {
      const { rows } = await this.#q.query<SearchRow>(CASE_TEXT_SEARCH_SQL, [q.query, courts, limit]);
      if (rows[0]?.loaded !== true) return null;
      return rows.flatMap((r) =>
        r.cluster_id === null
          ? []
          : [
              {
                clusterId: Number(r.cluster_id),
                caseName: r.case_name ?? "",
                dateFiled: r.date_filed ?? "",
                courtId: r.court_id ?? "",
                citations: JSON.parse(r.citations ?? "[]") as string[],
                citeCount: r.cite_count ?? 0,
                snippet: (r.snippet ?? "").replace(/\s+/g, " ").trim(),
              },
            ],
      );
    } catch {
      return null;
    }
  }

  /**
   * The text of a case, its opinions joined lead first: "" when the store holds none for it (the snapshot is a
   * quarter old at most, so the live source may still have it). Null when the store cannot answer at all.
   */
  async read(clusterId: number): Promise<string | null> {
    try {
      const { rows } = await this.#q.query<{ loaded: boolean; body: string | null }>(CASE_TEXT_READ_SQL, [clusterId]);
      if (rows[0]?.loaded !== true) return null;
      return rows.flatMap((r) => (r.body ? [r.body.trim()] : [])).join("\n\n");
    } catch {
      return null;
    }
  }

  /** What is loaded, or null when the store is empty, being reloaded, or unreadable. */
  async snapshot(): Promise<CaseTextSnapshot | null> {
    try {
      const { rows } = await this.#q.query<{ snapshot_date: string; opinions: string; loaded_at: string }>(
        "select snapshot_date::text as snapshot_date, opinions::text as opinions, loaded_at::text as loaded_at from public.case_index_text_snapshots",
      );
      const r = rows[0];
      return r ? { snapshotDate: r.snapshot_date, opinions: Number(r.opinions), loadedAt: r.loaded_at } : null;
    } catch {
      return null;
    }
  }
}
