/**
 * The federal courts' case list in our database (`court_dockets`): what a lookup returns, and the docket numbers
 * written in a text. Browser-safe: types and a pattern only.
 */

export interface DocketFound {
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
  natureOfSuit: string;
  /** The free copy of the case's filings, as far as anyone has shared them. */
  filingsUrl: string;
  /** The court's own docket report (PACER login and fees), when known. */
  pacerUrl: string | null;
}

export interface CourtDockets {
  /**
   * The dockets a number or a name finds, best first. `dockets` is empty when the list holds none. Null when the
   * list cannot answer (not loaded, or the database failed).
   */
  search(q: { number?: string; name?: string; court?: string; year?: number; limit?: number }): Promise<{ release: { snapshot: string }; dockets: DocketFound[]; more: boolean } | null>;
}

// "1:20-cv-03010", "20-cv-3010", "2:19-bk-12345-ABC", "23-mj-00012": the case type is what tells a docket number from a date or a statute.
const TYPED = /(?<![\w-])(?:\d{1,2}:)?\d{2}-?(?:cv|cr|md|mc|mj|bk|ap|po|sw|misc|civ|crim)-?\d{1,7}(?:-[A-Za-z]{2,4}){0,3}(?![\w])/gi;
// "No. 22-451", "Docket No. 21-16506", "case number 22-11068": a bare year and sequence counts only when it is called a number.
const CALLED = /(?:\b(?:docket|case|appeal)\s+(?:no\.?|number|#)|\bNos?\.)\s*((?:\d{1,2}:)?\d{2}-\d{1,7})(?![\w-])/gi;

/** The federal docket numbers written in a text, in order, each once; at most `max`. */
export function docketNumbersIn(text: string, max = 2): string[] {
  const found = [...[...text.matchAll(TYPED)].map((m) => ({ at: m.index, number: m[0] })), ...[...text.matchAll(CALLED)].map((m) => ({ at: m.index, number: m[1]! }))].sort((a, b) => a.at - b.at);
  const out: string[] = [];
  for (const f of found) {
    const key = f.number.toLowerCase();
    if (!out.some((o) => o.toLowerCase() === key)) out.push(f.number);
    if (out.length === max) break;
  }
  return out;
}
