import type { Queryable } from "../types";

/**
 * Opinion text in Postgres (`case_index_opinions`; migration 20261229000100): CourtListener's bulk opinions file
 * as plain text, beside the case index it joins for names and citations. Public case law only.
 *
 * It answers only while its snapshot row exists (the loader writes it last), and never fails a caller: a store
 * that is not loaded, or a database error, is `null`, and the caller asks the live source instead.
 */

/** The expression the words index is built on; a search that writes it any other way cannot use the index. */
const WORDS = "to_tsvector('english', left(o.body, 500000))";

/**
 * The most matches a search weighs: the most cited ones, picked from the table's small rows. Weighing a match
 * means reading its text and listing its words again, about 10 ms an opinion (measured 2026-12-28 on 54,000
 * real opinions: 200 took 1.2 to 3.5 seconds), so the number is kept small.
 */
export const CASE_TEXT_CANDIDATES = 40;
/**
 * The most cited matches a search starts from, and how much of each one's opening is counted to pick the
 * candidates from them. 400 and 30,000 characters ranked best on every Supreme Court opinion (2026-12-28: a pool
 * of 200 was worse) and cost about 0.3 seconds a search there. Not yet measured on the lower courts.
 */
export const CASE_TEXT_POOL = 400;
export const CASE_TEXT_HEAD = 30000;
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
  /** Rows of the citation map; zero when it is not loaded. */
  cites: number;
  loadedAt: string;
}

/** A later case that cites the one asked about. */
export interface CaseTextCiter {
  clusterId: number;
  /** "" when the case index does not hold the case. */
  caseName: string;
  dateFiled: string;
  courtId: string;
  citations: string[];
}

/** The later cases the treatment check reads from, each list best first and at most CASE_TEXT_CITERS long. */
export interface CaseTextCiting {
  /** The snapshot's date ("YYYY-MM-DD"): nothing filed after it is here. */
  through: string;
  /** The opinion ids of the case asked about. */
  opinionIds: number[];
  /** Cases citing it with words of negative treatment or caution, most recent first, and most cited first. */
  recent: CaseTextCiter[];
  cited: CaseTextCiter[];
  /** With those words, from the same court or the Supreme Court (the courts that can overrule it), most recent first. */
  binding: CaseTextCiter[];
  /** Of those, the ones whose text says overrule or abrogate beside the case's name, the most insistent first. */
  overruling: CaseTextCiter[];
  /** Cases citing it with an appeal's words, oldest first; empty unless asked for. */
  history: CaseTextCiter[];
  /** How many cases cite it with those words (negative, plus history when asked for). */
  found: number;
}

/** The most cases in each of a citing answer's lists. */
export const CASE_TEXT_CITERS = 12;

/** The word stems counted in each opening, from `w.phrased` (the query as a tsquery) and `$1` (the query as typed). */
export const CASE_TEXT_STEMS_SQL = `case when w.phrased::text like '%!%' or w.phrased::text like '%|%' then null
              else (select array_agg(regexp_replace(l, 'i$', '')) from unnest(tsvector_to_array(to_tsvector('english', $1))) l
                    where length(regexp_replace(l, 'i$', '')) >= 3) end`;

/**
 * The least citations an opinion has in each tier the search asks in turn; 0 is every opinion. Each tier above 0
 * has a words index of its own (`case_index_opinions_words_<n>_idx`, with this number in its condition).
 */
export const CASE_TEXT_TIERS = [500, 50, 0] as const;

/** True when no tier before this one held a full pool. */
const fullBefore = (earlier: readonly number[]): string =>
  earlier.length === 0 ? "true" : earlier.map((min) => `(select count(*) from pool${min}) < ${CASE_TEXT_POOL}`).join(" and ");

/** One tier's pool: read only when the tiers before it fell short. The condition is written as the index has it. */
const poolOf = (min: number, earlier: readonly number[]): string => `
  select o.opinion_id, o.cite_count
  from public.case_index_opinions o, q, s
  where s.loaded and numnode(q.words) > 0 and ${fullBefore(earlier)}${min > 0 ? ` and o.cite_count >= ${min}` : ""} and ${WORDS} @@ q.words
    and ($2::text[] is null or o.court_id = any($2::text[]))
  order by o.cite_count desc, o.opinion_id desc
  limit ${CASE_TEXT_POOL}`;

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
                         else regexp_replace(w.phrased::text, '<[0-9-]+>', '&', 'g')::tsquery end as words,
         -- The query's word stems, for the count below; none when a word is ruled out (its stem would count for it)
         -- or the query is an either-or (an opinion holding one side would count as holding nothing). A stem ending
         -- in "i" stands for a word ending in "y" (duti, duty), so the "i" is dropped to match both.
         ${CASE_TEXT_STEMS_SQL} as stems
  from (select websearch_to_tsquery('english', $1) as phrased) w
),
-- The most cited opinions holding every word: small rows only, no text read. Asked of the much-cited opinions
-- first, each tier through its own small words index: when a tier holds a full pool, those are the most cited of
-- all, and the tiers below are never read. Without this every match was weighed to find them: 29,000 rows and
-- 3 of 4.6 seconds for four ordinary words, and past two minutes for "summary judgment" (2026-12-30).
${CASE_TEXT_TIERS.map((min, i) => `pool${min} as materialized (${poolOf(min, CASE_TEXT_TIERS.slice(0, i))}),`).join("\n")}
pool as (
${CASE_TEXT_TIERS.map((min, i) => `  select * from pool${min} where ${fullBefore(CASE_TEXT_TIERS.slice(0, i))}${i < CASE_TEXT_TIERS.length - 1 ? ` and (select count(*) from pool${min}) >= ${CASE_TEXT_POOL}` : ""}`).join("\n  union all\n")}
),
-- Of those, the ones whose opening is most about the query: how often its scarcest word stem appears in the
-- first ${CASE_TEXT_HEAD} characters, damped by length, times the citation weight. Citation count alone returned
-- famous opinions that merely hold the words (measured on every Supreme Court opinion, 2026-12-28).
hits as materialized (
  select p.opinion_id
  from pool p join public.case_index_opinions o on o.opinion_id = p.opinion_id cross join q
  cross join lateral (select lower(left(o.body, ${CASE_TEXT_HEAD})) as head offset 0) b
  order by coalesce((select min((length(b.head) - length(replace(b.head, st, ''))) / length(st))::float from unnest(q.stems) st), 1)
             / sqrt(length(b.head) + 2000.0) * ln(p.cite_count + 2) desc, p.cite_count desc, p.opinion_id desc
  limit ${CASE_TEXT_CANDIDATES}
),
scored as (
  select distinct on (o.cluster_id) o.cluster_id, o.opinion_id, o.cite_count, o.court_id, o.date_filed,
    ts_rank_cd(v.words, q.phrased, 1) * ln(o.cite_count + 2) as score
  from hits h join public.case_index_opinions o on o.opinion_id = h.opinion_id
  cross join q
  -- Each candidate's words are listed once (offset 0 keeps Postgres from writing the expression in twice).
  cross join lateral (select ${WORDS} as words offset 0) v
  where v.words @@ q.phrased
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

/** How many of the most cited later opinions (of the case's own court or the Supreme Court) are read for an overruling. */
export const CASE_TEXT_OVERRULING_POOL = 300;
/** Words in a case name that no later opinion calls the case by. */
const NAME_STOPWORDS = ["united", "states", "state", "people", "commonwealth", "the", "city", "county", "matter", "estate", "inc", "rel", "parte", "application", "and", "for", "board", "department", "company", "corp", "ltd", "llc"]
  .map((w) => `'${w}'`)
  .join(",");

/**
 * The later cases that cite a case and hold treatment words, picked from the opinions' small rows (the loader
 * set `signals` from each text), so no text is read here. It answers only while the snapshot counts a citation
 * map: an empty map would otherwise read as "nothing cites this case".
 */
export const CASE_TEXT_CITING_SQL = `
with s as (
  select coalesce((select cites > 0 from public.case_index_text_snapshots), false) as loaded,
         (select snapshot_date::text from public.case_index_text_snapshots) as through
),
-- The court of the case asked about: a later opinion of that court, or of the Supreme Court, can overrule it.
tc as (select max(t.court_id) as court_id from public.case_index_opinions t where t.cluster_id = $1),
-- The word a later opinion calls the case by (its first party, or the second when the first is a government),
-- as a pattern: "overrule" or "abrogate" within a sentence of that word. Null when the name gives no such word.
nm as (
  select '(overrul|abrogat)[a-z]*[^.]{0,200}\\m' || n.w || '\\M|\\m' || n.w || '\\M[^.]{0,200}(overrul|abrogat)' as pattern
  from (select (select u.p from unnest(regexp_split_to_array(regexp_replace(k.case_name, '[^A-Za-z ]', ' ', 'g'), '\\s+')) with ordinality u(p, i)
                where length(u.p) >= 3 and lower(u.p) not in (${NAME_STOPWORDS})
                order by u.i limit 1) as w
        from public.case_index_cases k where k.cluster_id = $1) n
),
citers as materialized (
  select o.cluster_id, bit_or(o.signals) as signals, max(o.cite_count) as cite_count, max(o.date_filed) as date_filed, max(o.court_id) as court_id
  from public.case_index_opinions t
  join public.case_index_cites m on m.cited_opinion_id = t.opinion_id
  join public.case_index_opinions o on o.opinion_id = m.citing_opinion_id, s
  where s.loaded and t.cluster_id = $1 and o.cluster_id <> $1 and o.signals > 0
  group by o.cluster_id
),
picked as (
  (select 'recent' as how, row_number() over (order by c.date_filed desc nulls last, c.cluster_id) as rn, c.cluster_id, c.date_filed, c.court_id
     from citers c where c.signals & 1 = 1 order by 2 limit ${CASE_TEXT_CITERS * 2})
  union all
  (select 'cited', row_number() over (order by c.cite_count desc, c.cluster_id), c.cluster_id, c.date_filed, c.court_id
     from citers c where c.signals & 1 = 1 order by 2 limit ${CASE_TEXT_CITERS * 2})
  union all
  (select 'binding', row_number() over (order by c.date_filed desc nulls last, c.cluster_id), c.cluster_id, c.date_filed, c.court_id
     from citers c, tc where c.signals & 1 = 1 and (c.court_id = tc.court_id or c.court_id = 'scotus') order by 2 limit ${CASE_TEXT_CITERS * 2})
  union all
  -- Read only for the ${CASE_TEXT_OVERRULING_POOL} most cited opinions of such a court: an overruling is much cited, and each text is read whole.
  (select 'overruling', row_number() over (order by x.said desc, x.date_filed desc nulls last, x.cluster_id), x.cluster_id, x.date_filed, x.court_id
     from (select c.cluster_id, c.date_filed, c.court_id,
                  (select coalesce(sum(regexp_count(o.body, nm.pattern, 1, 'i')), 0) from public.case_index_opinions o where o.cluster_id = c.cluster_id) as said
           from (select c.* from citers c, tc where c.signals & 1 = 1 and (c.court_id = tc.court_id or c.court_id = 'scotus')
                 order by c.cite_count desc, c.cluster_id limit ${CASE_TEXT_OVERRULING_POOL}) c, nm
           where nm.pattern is not null offset 0) x
     where x.said > 0 order by 2 limit ${CASE_TEXT_CITERS * 2})
  union all
  (select 'history', row_number() over (order by c.date_filed asc nulls last, c.cluster_id), c.cluster_id, c.date_filed, c.court_id
     from citers c where $2::boolean and c.signals & 2 = 2 order by 2 limit ${CASE_TEXT_CITERS * 2})
)
select s.loaded, s.through, p.how, p.cluster_id::text as cluster_id, coalesce(k.case_name, '') as case_name,
  coalesce(p.date_filed::text, '') as date_filed, p.court_id,
  (select count(*) from citers c where c.signals & 1 = 1)::int as found,
  (select count(*) from citers c where $2::boolean and c.signals & 2 = 2)::int as history_found,
  (select coalesce(array_agg(t.opinion_id order by t.opinion_id), '{}')::text from public.case_index_opinions t where t.cluster_id = $1) as opinion_ids,
  (select coalesce(json_agg(x.volume || ' ' || x.reporter || ' ' || x.page order by x.reporter_key, x.volume, x.page), '[]'::json)::text
     from public.case_index_citations x where x.cluster_id = p.cluster_id) as citations
from s left join picked p on s.loaded left join public.case_index_cases k on k.cluster_id = p.cluster_id
order by p.how, p.rn`;

/** A case's opinions, lead first (the kinds sort that way), then in CourtListener's order. */
export const CASE_TEXT_READ_SQL = `
select s.loaded, o.body
from (select exists (select 1 from public.case_index_text_snapshots) as loaded) s
left join public.case_index_opinions o on s.loaded and o.cluster_id = $1
order by o.kind, o.opinion_id`;

/**
 * Each case once, the first kept: CourtListener holds some cases under two cluster ids (same name, same day, same court),
 * and a list of twelve would otherwise show six.
 */
function once<T extends { caseName: string; dateFiled: string; courtId: string }>(list: readonly T[]): T[] {
  const seen = new Set<string>();
  return list.filter((c) => {
    const name = c.caseName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    // Without a date two cases of one name cannot be told to be the same, so both stay.
    if (!name || !c.dateFiled) return true;
    const key = `${name}|${c.dateFiled}|${c.courtId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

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

interface CitingRow {
  loaded: boolean;
  through: string | null;
  how: string | null;
  cluster_id: string | null;
  case_name: string | null;
  date_filed: string | null;
  court_id: string | null;
  found: number | null;
  history_found: number | null;
  opinion_ids: string | null;
  citations: string | null;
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
      return once(rows.flatMap((r) =>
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
      ));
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

  /**
   * The later cases that cite a case with treatment words: empty lists when none does. `history` also asks for
   * those with an appeal's words. Null when the store cannot answer (not loaded, no citation map, or the
   * database failed).
   */
  async citing(clusterId: number, opts: { history: boolean }): Promise<CaseTextCiting | null> {
    try {
      const { rows } = await this.#q.query<CitingRow>(CASE_TEXT_CITING_SQL, [clusterId, opts.history]);
      const first = rows[0];
      if (first?.loaded !== true || !first.through) return null;
      // Twice as many rows as wanted come back: CourtListener holds some cases twice, and each is listed once.
      const list = (how: string): CaseTextCiter[] =>
        once(
          rows.flatMap((r) =>
            r.how === how && r.cluster_id !== null
              ? [{ clusterId: Number(r.cluster_id), caseName: r.case_name ?? "", dateFiled: r.date_filed ?? "", courtId: r.court_id ?? "", citations: JSON.parse(r.citations ?? "[]") as string[] }]
              : [],
          ),
        ).slice(0, CASE_TEXT_CITERS);
      return {
        through: first.through,
        opinionIds: (first.opinion_ids ?? "{}").replace(/[{}]/g, "").split(",").filter(Boolean).map(Number),
        recent: list("recent"),
        cited: list("cited"),
        binding: list("binding"),
        overruling: list("overruling"),
        history: list("history"),
        found: (first.found ?? 0) + (first.history_found ?? 0),
      };
    } catch {
      return null;
    }
  }

  /** What is loaded, or null when the store is empty, being reloaded, or unreadable. */
  async snapshot(): Promise<CaseTextSnapshot | null> {
    try {
      const { rows } = await this.#q.query<{ snapshot_date: string; opinions: string; cites: string; loaded_at: string }>(
        "select snapshot_date::text as snapshot_date, opinions::text as opinions, cites::text as cites, loaded_at::text as loaded_at from public.case_index_text_snapshots",
      );
      const r = rows[0];
      return r ? { snapshotDate: r.snapshot_date, opinions: Number(r.opinions), cites: Number(r.cites), loadedAt: r.loaded_at } : null;
    } catch {
      return null;
    }
  }
}
