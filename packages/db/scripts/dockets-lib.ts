/**
 * CourtListener's bulk docket file as rows of `court_dockets` (migration 20270102000100). Pure: no I/O.
 */
import { docketNumberKey } from "../src/stores/court-dockets";

/** The columns read from `dockets-<date>.csv`, in the order `docketRow` takes them. */
export const DOCKET_FILE_COLUMNS = [
  "id", "court_id", "docket_number", "case_name", "case_name_full", "date_filed", "date_terminated", "date_last_filing",
  "assigned_to_str", "referred_to_str", "nature_of_suit", "cause", "jury_demand", "pacer_case_id", "filepath_ia_json",
] as const;

/** The columns of `court_dockets` a load writes, in the order `docketRow` gives them. */
export const DOCKET_TABLE_COLUMNS = [
  "id", "court", "docket_number", "number_key", "case_name", "date_filed", "date_terminated", "date_last_filing",
  "assigned_to", "referred_to", "nature_of_suit", "cause", "jury_demand", "pacer_case_id", "ia_json",
] as const;

/** The columns read from `courts-<date>.csv`. */
export const COURT_FILE_COLUMNS = ["id", "full_name", "citation_string", "jurisdiction"] as const;

/** The indexes a load drops before the rows go in and builds after, exactly as the migration writes them. */
export const DOCKET_INDEXES = [
  "create index court_dockets_number_idx on public.court_dockets (number_key, court)",
  "create index court_dockets_name_idx on public.court_dockets using gin (to_tsvector('simple', regexp_replace(lower(case_name), '[^a-z0-9]+', ' ', 'g')))",
] as const;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (v: string | null | undefined) => (v && DATE.test(v) && v >= "1700-01-01" && v <= "2200-01-01" ? v : null);
const text = (v: string | null | undefined, max: number) => (v ?? "").replace(/\u0000/g, "").replace(/\s+/g, " ").trim().slice(0, max);

/** A court of the file as a row of `docket_courts`, or null when it is not a federal court. */
export function courtRow([id, name, citation, jurisdiction]: (string | null)[]): string[] | null {
  if (!id || !jurisdiction?.startsWith("F")) return null;
  return [id, text(name, 200) || id, text(citation, 80), jurisdiction];
}

/**
 * A docket of the file as a row of `court_dockets`, or null when its court is not one of `courts` or it has
 * neither a number nor a name. The name is the file's short caption, else its full one.
 */
export function docketRow(v: (string | null)[], courts: ReadonlySet<string>): (string | null)[] | null {
  const [id, court, number, name, fullName, filed, terminated, lastFiling, judge, referred, suit, cause, jury, pacer, ia] = v;
  if (!id || !/^\d+$/.test(id) || !court || !courts.has(court)) return null;
  const docketNumber = text(number, 120);
  const caseName = text(name, 500) || text(fullName, 500);
  if (!docketNumber && !caseName) return null;
  return [
    id, court, docketNumber, docketNumber ? docketNumberKey(docketNumber).key : "", caseName, date(filed), date(terminated), date(lastFiling),
    text(judge, 200), text(referred, 200), text(suit, 200), text(cause, 200), text(jury, 80), pacer && /^\d+$/.test(pacer) ? pacer : null, text(ia, 300),
  ];
}
