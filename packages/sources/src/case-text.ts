/**
 * Opinion text in our own database: CourtListener's bulk opinions file as plain text, searched and read in place
 * of its live API. Implemented outside this package (`PostgresCaseText` in `@spector/db`).
 */
import type { ClFoundCase } from "./courtlistener";

/** A case whose opinions hold a search's words. */
export interface CaseTextHit {
  clusterId: number;
  caseName: string;
  /** "YYYY-MM-DD", or "". */
  dateFiled: string;
  courtId: string;
  /** Every citation the case index holds for the case, as "volume reporter page"; never empty. */
  citations: string[];
  /** The words of the opinion around the search's terms. */
  snippet: string;
}

export interface CaseText {
  /**
   * The cases whose opinions hold the query's words, best first, within `courts` when given. An empty list is
   * never "no such case": the store is a snapshot and matches every word, so the live source may still find one.
   * Null when the store cannot answer at all (not loaded, being reloaded, or the database failed).
   */
  search(q: { query: string; courts?: readonly string[]; limit?: number }): Promise<CaseTextHit[] | null>;
  /** A case's opinions as plain text, lead first; "" when the store holds none for it; null when it cannot answer. */
  read(clusterId: number): Promise<string | null>;
}

/** Reporters that reprint a decision: a case is cited to its official reporter first when it has one. */
const REPRINT =
  /^(?:N\.E\.|N\.W\.|S\.E\.|S\.W\.|So\.|A\.(?=[23]d|\s)|P\.(?=[23]d|\s)|S\. ?Ct\.|L\. ?Ed\.|N\.Y\.S\.|Cal\. ?Rptr\.|F\. ?Supp\.|B\.R\.|WL\b|LEXIS\b)|Slip Op/;

/** The citation to lead with: the first from an official reporter, or the first there is. */
export function leadCitation(citations: readonly string[]): string {
  const reporterOf = (c: string) => c.replace(/^\S+\s+/, "");
  return citations.find((c) => !REPRINT.test(reporterOf(c))) ?? citations[0] ?? "";
}

/** A hit as a found case, its official citation first; null when it has no citation and so cannot be cited. */
export function foundFromText(hit: CaseTextHit): ClFoundCase | null {
  const citation = leadCitation(hit.citations);
  if (!citation) return null;
  return {
    clusterId: hit.clusterId,
    caseName: hit.caseName,
    citation,
    citations: [citation, ...hit.citations.filter((c) => c !== citation)],
    courtId: hit.courtId,
    dateFiled: hit.dateFiled,
    snippet: hit.snippet,
    url: `https://www.courtlistener.com/opinion/${hit.clusterId}/-/`,
  };
}
