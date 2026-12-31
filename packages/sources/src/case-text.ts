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
  /**
   * The later cases that cite a case with treatment words, from the citation map: empty lists when none does.
   * Nothing filed after `through` is in it, so the caller still asks the live source for what came later.
   * Null when the store cannot answer (not loaded, or no citation map).
   */
  citing?(clusterId: number, opts: { history: boolean; above?: Readonly<Record<string, readonly string[]>> }): Promise<CaseTextCiting | null>;
}

/** A later case that cites the one asked about. */
export interface CaseTextCiter {
  clusterId: number;
  caseName: string;
  dateFiled: string;
  courtId: string;
  citations: string[];
}

export interface CaseTextCiting {
  /** The snapshot's date, "YYYY-MM-DD". */
  through: string;
  /** The opinion ids of the case asked about. */
  opinionIds: number[];
  /** With words of negative treatment or caution: most recent first, and most cited first. */
  recent: CaseTextCiter[];
  cited: CaseTextCiter[];
  /** With those words, from the same court or the Supreme Court (the courts that can overrule it), most recent first. */
  binding: CaseTextCiter[];
  /** Of those, the ones whose text says overrule or abrogate beside the case's name, the most insistent first. */
  overruling: CaseTextCiter[];
  /** With an appeal's words, oldest first; empty unless asked for. */
  history: CaseTextCiter[];
  found: number;
}

/**
 * Reporters that reprint a decision, or collect decisions on one subject (Fed. R. Serv., U.S.L.W.), and the
 * database numbers (LEXIS, WL): a case is cited to its official reporter first when it has one.
 */
const REPRINT =
  /^(?:N\.E\.|N\.W\.|S\.E\.|S\.W\.|So\.|A\.(?=[23]d|\s)|P\.(?=[23]d|\s)|S\. ?Ct\.|L\. ?Ed\.|N\.Y\.S\.|Cal\. ?Rptr\.|F\. ?Supp\.|B\.R\.|Fed\. ?R\. ?(?:Evid\. ?)?Serv\.|U\.S\.L\.W\.|A\.L\.R\.|Media L\. ?Rep\.)|Slip Op|\bLEXIS\b|\bWL\b/;

/**
 * The citation to lead with: the United States Reports when the case is there, else the first from an official
 * reporter, else the first there is. The store lists a case's citations in reporter order, so without the first
 * rule Mitchell v. Forsyth led with "2 Fed. R. Serv. 3d 221", not "472 U.S. 511" (production, 2026-12-30).
 */
export function leadCitation(citations: readonly string[]): string {
  const reporterOf = (c: string) => c.replace(/^\S+\s+/, "");
  return (
    citations.find((c) => /^\d+ U\. ?S\. \d+$/.test(c)) ?? citations.find((c) => !REPRINT.test(reporterOf(c))) ?? citations[0] ?? ""
  );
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
