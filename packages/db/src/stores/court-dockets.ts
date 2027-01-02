import type { Queryable } from "../types";

/**
 * The federal courts' case list (migration 20270102000100): a docket to a row, from CourtListener's bulk file.
 * Found by docket number or by the words of the case's name. Public court records only; the server's alone.
 */

export interface CourtDocket {
  /** CourtListener's id for the docket. */
  id: number;
  court: string;
  courtName: string;
  /** How the court is cited ("N.D. Fla."), or "". */
  courtCitation: string;
  docketNumber: string;
  caseName: string;
  /** "YYYY-MM-DD" or null. */
  dateFiled: string | null;
  dateTerminated: string | null;
  dateLastFiling: string | null;
  judge: string;
  referredTo: string;
  natureOfSuit: string;
  cause: string;
  juryDemand: string;
  /** The free copy of the case's filings, as far as anyone has shared them. */
  filingsUrl: string;
  /** The court's own docket report (a PACER login and its fees apply), for a district or bankruptcy case PACER numbers. */
  pacerUrl: string | null;
  /** The docket as the Internet Archive holds it, when it does. */
  archiveUrl: string | null;
}

export interface DocketRelease {
  /** The day of the bulk file, "YYYY-MM-DD". */
  snapshot: string;
}

export interface DocketsFound {
  release: DocketRelease;
  dockets: CourtDocket[];
  /** True when a name search matched more cases than it weighs: the ones shown are a sample, and a court or a year narrows it. */
  more: boolean;
}

/** CourtListener's id for a court whose PACER site goes by another. */
const PACER_HOST: Readonly<Record<string, string>> = { arb: "azb", nebraskab: "neb" };

/** The most dockets one search returns. */
export const DOCKET_MAX_RESULTS = 25;
/** How many dockets a name search weighs before it orders them: a name thousands of cases share is cut here. */
export const DOCKET_NAME_POOL = 3000;

const NUMBER = /(?:^|[^0-9])(?:(?:19|20)(\d{2})-|(\d{2})(?:-([a-z]{1,4})-?|([a-z]{1,4})-?|-))0*(\d{1,7})(?![0-9])/;

/**
 * A docket number as the list keys it, and the case type written in it ("cv", "cr", "bk") or "". "9:23-cv-01698",
 * "23cv1698" and "1:23-CV-1698-ABC" are all "23-1698": the office and the judge's initials are left out, since
 * lawyers write the number with and without them. A number not written as year and sequence is keyed in lower
 * case without its spaces.
 */
export function docketNumberKey(written: string): { key: string; type: string } {
  const s = written.toLowerCase().replace(/\s+/g, "");
  const m = NUMBER.exec(s);
  if (!m) return { key: s.slice(0, 40), type: "" };
  return { key: `${m[1] ?? m[2]}-${Number(m[5])}`, type: m[3] ?? m[4] ?? "" };
}

/** Words that say nothing about which case is meant. */
const NOISE = new Set(["v", "vs", "the", "of", "in", "re", "et", "al", "and", "a"]);

const FORM = new Set(["inc", "incorporated", "co", "company", "corp", "corporation", "llc", "ltd", "limited", "lp", "llp", "plc", "pc", "na"]);

/** The words of a case's name a search looks for, at most eight. */
export function docketNameWords(typed: string): string[] {
  const words = typed.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const kept = words.filter((w) => !NOISE.has(w));
  // "3M Co." is "3M Company" on its docket and "Apple Inc." is "Apple, Inc.": the kind of company is left out when names remain.
  const names = kept.filter((w) => !FORM.has(w) && (w.length > 1 || /\d/.test(w)));
  return (names.length >= 2 ? names : kept.length ? kept : words).slice(0, 8);
}

/** A docket number as a person types it, made ready to key: "No." dropped, a four-digit year before the case type cut to two. */
export function typedDocketNumber(typed: string): string {
  return typed
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/^(?:case)?(?:nos?\.?|#)(?=\d)/, "")
    .replace(/(^|[^0-9])(?:19|20)(\d{2})(?=-?[a-z]{1,4}-?\d)/, "$1$2");
}

/** The indexed expression, exactly as the migration writes it: a search that words it differently reads every row. */
const NAME_WORDS = "to_tsvector('simple', regexp_replace(lower(d.case_name), '[^a-z0-9]+', ' ', 'g'))";

const FIELDS = `d.id::text as id, d.court, d.docket_number, d.case_name, d.date_filed::text as date_filed, d.date_terminated::text as date_terminated,
  d.date_last_filing::text as date_last_filing, d.assigned_to, d.referred_to, d.nature_of_suit, d.cause, d.jury_demand, d.pacer_case_id, d.ia_json`;
const SHOWN = `d.*, c.name as court_name, c.citation as court_citation, c.jurisdiction`;

/**
 * Dockets by number: `$1` the number's key, `$2` a court or null, `$3` the case type written or '', `$4` how
 * many, `$5` the number as typed. A docket whose number begins as typed comes first (the office: "4:23-cv-123"
 * is not "2:23-cv-123"), then one whose number holds the case type, then one PACER numbers (the court's own docket, not one made from an opinion), then the newest. One row with a null id when
 * nothing matches; no row when the list is not loaded.
 */
export const DOCKET_NUMBER_SQL = `
select r.snapshot::text as snapshot, ${SHOWN}
from public.court_docket_releases r
left join lateral (
  select ${FIELDS}, d.date_filed as filed, false as more,
    (starts_with(replace(lower(d.docket_number), '-', ''), replace($5, '-', ''))::int * 2 + ($3 <> '' and position($3 in lower(d.docket_number)) > 0)::int) as typed
  from public.court_dockets d
  where d.number_key = $1 and ($2::text is null or d.court = $2)
  order by typed desc, (d.pacer_case_id is not null) desc, d.date_filed desc nulls last, d.id
  limit $4
) d on true
left join public.docket_courts c on c.id = d.court
order by d.typed desc nulls last, (d.pacer_case_id is not null) desc, d.filed desc nulls last, d.id`;

/**
 * Dockets by the words of the case's name: `$1` the words, `$2` a court or null, `$3` a filing year or null,
 * `$4` how many. Every word must be in the name; the shortest name comes first (the closest to what was typed),
 * then the newest. A name more than ${DOCKET_NAME_POOL} cases carry is weighed over that many of them only, and
 * `more` says so. One row with a null id when nothing matches; no row when the list is not loaded.
 */
export const DOCKET_NAME_SQL = `
with q as (select plainto_tsquery('simple', $1) as words)
select r.snapshot::text as snapshot, ${SHOWN}
from public.court_docket_releases r
left join lateral (
  select p.*, count(*) over () >= ${DOCKET_NAME_POOL} as more from (
    select ${FIELDS}, d.date_filed as filed, length(d.case_name) as len
    from public.court_dockets d, q
    where numnode(q.words) > 0 and ${NAME_WORDS} @@ q.words
      and ($2::text is null or d.court = $2)
      and ($3::int is null or (d.date_filed >= make_date($3::int, 1, 1) and d.date_filed < make_date($3::int + 1, 1, 1)))
    limit ${DOCKET_NAME_POOL}
  ) p
  order by p.len, (p.pacer_case_id is not null) desc, p.filed desc nulls last, p.id
  limit $4
) d on true
left join public.docket_courts c on c.id = d.court
order by d.len nulls last, (d.pacer_case_id is not null) desc, d.filed desc nulls last, d.id`;

/** One docket by CourtListener's id: `$1`. One row with a null id when there is none; no row when not loaded. */
export const DOCKET_SQL = `
select r.snapshot::text as snapshot, ${SHOWN}
from public.court_docket_releases r
left join lateral (select ${FIELDS}, false as more from public.court_dockets d where d.id = $1::bigint) d on true
left join public.docket_courts c on c.id = d.court`;

interface Row {
  snapshot: string;
  id: string | null;
  court: string | null;
  court_name: string | null;
  court_citation: string | null;
  jurisdiction: string | null;
  docket_number: string | null;
  case_name: string | null;
  date_filed: string | null;
  date_terminated: string | null;
  date_last_filing: string | null;
  assigned_to: string | null;
  referred_to: string | null;
  nature_of_suit: string | null;
  cause: string | null;
  jury_demand: string | null;
  pacer_case_id: string | null;
  ia_json: string | null;
  more: boolean | null;
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 75) || "case";

function shown(r: Row): CourtDocket[] {
  if (r.id === null) return [];
  const court = r.court ?? "";
  const pacer = r.pacer_case_id && /^\d+$/.test(r.pacer_case_id) && (r.jurisdiction === "FD" || r.jurisdiction === "FB") && /^[a-z]+$/.test(court);
  return [
    {
      id: Number(r.id),
      court,
      courtName: r.court_name ?? court,
      courtCitation: r.court_citation ?? "",
      docketNumber: r.docket_number ?? "",
      caseName: r.case_name ?? "",
      dateFiled: r.date_filed,
      // The source holds some closing dates earlier than the filing: such a date is not shown.
      dateTerminated: r.date_terminated && r.date_filed && r.date_terminated < r.date_filed ? null : r.date_terminated,
      dateLastFiling: r.date_last_filing,
      judge: r.assigned_to ?? "",
      referredTo: r.referred_to ?? "",
      natureOfSuit: r.nature_of_suit ?? "",
      cause: r.cause ?? "",
      juryDemand: r.jury_demand ?? "",
      filingsUrl: `https://www.courtlistener.com/docket/${r.id}/${slug(r.case_name ?? "")}/`,
      pacerUrl: pacer ? `https://ecf.${PACER_HOST[court] ?? court}.uscourts.gov/cgi-bin/DktRpt.pl?${r.pacer_case_id}` : null,
      archiveUrl: r.ia_json && /^https:\/\/(www\.)?archive\.org\//.test(r.ia_json) ? r.ia_json : null,
    },
  ];
}

// Kept by the database connection, not the store: the app makes a store for each request.
const COURTS = new WeakMap<object, { at: number; list: { id: string; name: string; citation: string; jurisdiction: string }[] }>();

export class PostgresCourtDockets {
  readonly #q: Queryable;

  constructor(q: Queryable) {
    this.#q = q;
  }

  /** `limit` dockets of the `fetched` rows: the source holds some cases twice, and the second copy is left out. */
  async #read(sql: string, params: unknown[], limit: number): Promise<DocketsFound | null> {
    try {
      const { rows } = await this.#q.query<Row>(sql, params);
      const first = rows[0];
      if (!first) return null;
      const seen = new Set<string>();
      const dockets = rows.flatMap(shown).filter((d) => {
        const key = `${d.court}|${d.docketNumber.toLowerCase()}|${d.caseName.toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return { release: { snapshot: first.snapshot }, dockets: dockets.slice(0, limit), more: rows.some((r) => r.more === true) };
    } catch {
      return null;
    }
  }

  /**
   * The dockets a search names, best first: by `number` when one is given, else by the words of `name`. `court`
   * is CourtListener's id ("flnd"); `year` the year the case was filed (name searches). Null when the list is
   * not loaded, the database failed, or nothing to look for was given.
   */
  async search(q: { number?: string; name?: string; court?: string; year?: number; limit?: number }): Promise<DocketsFound | null> {
    const limit = Math.max(1, Math.min(q.limit ?? 10, DOCKET_MAX_RESULTS));
    const court = q.court?.trim().toLowerCase() || null;
    if (q.number?.trim()) {
      const typed = typedDocketNumber(q.number);
      const { key, type } = docketNumberKey(typed);
      if (!key) return null;
      return this.#read(DOCKET_NUMBER_SQL, [key, court, type, limit * 3, typed], limit);
    }
    const words = docketNameWords(q.name ?? "");
    if (words.length === 0) return null;
    const year = q.year !== undefined && Number.isInteger(q.year) && q.year >= 1789 && q.year <= 2200 ? q.year : null;
    return this.#read(DOCKET_NAME_SQL, [words.join(" "), court, year, limit * 3], limit);
  }

  /** The courts the list knows (about 400), kept for an hour once read, by every store over the same database. Null when the list cannot answer. */
  async courts(): Promise<{ id: string; name: string; citation: string; jurisdiction: string }[] | null> {
    const kept = COURTS.get(this.#q);
    if (kept && Date.now() - kept.at < 3_600_000) return kept.list;
    try {
      const { rows } = await this.#q.query<{ id: string; name: string | null; citation: string | null; jurisdiction: string | null }>(
        "select id, name, citation, jurisdiction from public.docket_courts order by id",
      );
      if (rows.length === 0) return null;
      const list = rows.map((r) => ({ id: r.id, name: r.name ?? "", citation: r.citation ?? "", jurisdiction: r.jurisdiction ?? "" }));
      COURTS.set(this.#q, { at: Date.now(), list });
      return list;
    } catch {
      return null;
    }
  }

  /** One docket by CourtListener's id; `dockets` is empty when the list holds none. Null when it cannot answer. */
  async docket(id: number): Promise<DocketsFound | null> {
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    return this.#read(DOCKET_SQL, [id], 1);
  }
}
