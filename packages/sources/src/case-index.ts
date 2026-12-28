/**
 * The case index: CourtListener's bulk files in our own database (which case sits at a citation, its name,
 * filing date and court). Asked before CourtListener's live API, so a citation it holds costs no request.
 * Implemented outside this package (`PostgresCaseIndex` in `@spector/db`).
 */

/** One citation to look up: the reporter as written ("F.3d", "F. 3d"), the volume and the first page. */
export interface CaseIndexCite {
  reporter: string;
  volume: string;
  page: string;
}

/** A case the index holds. */
export interface CaseIndexCase {
  clusterId: number;
  caseName: string;
  /** "YYYY-MM-DD", or "" when CourtListener has no filing date. */
  dateFiled: string;
  /** CourtListener's court id ("scotus"), or "" when the case's docket names none. */
  courtId: string;
  /** Every citation the index holds for the case, as "volume reporter page". */
  citations: string[];
}

export interface CaseIndex {
  /**
   * The cases at each citation, in the order asked: an empty list when the index holds none there. An empty
   * list is never "not found": the index is a snapshot, so the live source still has to be asked.
   * Null when the index cannot answer at all (not loaded, being reloaded, or the database failed).
   */
  lookup(cites: readonly CaseIndexCite[]): Promise<CaseIndexCase[][] | null>;
  /**
   * For each citation (a whole-number page), in the order asked: true when the index holds its reporter volume
   * on both sides of the page, with a case starting on a lower page and a case starting on a higher page that
   * was filed over a year before the snapshot. Such a volume was complete in CourtListener when the snapshot
   * was taken, so a case missing from it there is missing from CourtListener. Null when the index cannot answer.
   */
  holdsAround?(cites: readonly CaseIndexCite[]): Promise<boolean[] | null>;
}

/** The key a reporter is stored and looked up under: lower case, letters and digits only. */
export const caseIndexReporterKey = (reporter: string) => reporter.toLowerCase().replace(/[^a-z0-9]/g, "");
