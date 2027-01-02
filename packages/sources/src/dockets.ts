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
  /** The courts the list knows, each with its id, name ("District Court, S.D. New York") and citation ("S.D.N.Y."). Null when it cannot answer. */
  courts?(): Promise<DocketCourt[] | null>;
}

export interface DocketCourt {
  id: string;
  name: string;
  citation: string;
  /** "FD" a district court, "FB" a bankruptcy court, "F" an appellate court. */
  jurisdiction: string;
}

// What a message asks when it is about a case's docket and not the law a decision made: its number, its judge,
// when it was filed or closed, whether it is still open.
const ASKS_DOCKET =
  /\b(?:dockets?|case (?:number|no\.?|#)|civil action (?:number|no\.?)|cause (?:number|no\.?)|(?:who|which)(?: is| was|['’]s)? (?:the )?(?:judge|magistrate)|judge (?:is |was )?(?:assigned|presiding|handling)|assigned (?:to|judge)|when was .{0,80}? (?:filed|closed|terminated|dismissed)|(?:still|currently) (?:pending|open|active)|(?:been|was|is) (?:closed|terminated)|status of (?:the |this |that )?(?:case|lawsuit|suit|appeal|action|matter))\b/i;
const PARTY = String.raw`[A-Z][\w.&'’-]*(?:,? (?:[A-Z&][\w.&'’-]*|of|the|and|for|de|la|ex rel\.))*`;
const CASE_NAME = new RegExp(String.raw`(${PARTY}) v(?:s)?\.? (${PARTY})|\bIn re:? (${PARTY})`);
// Words a question opens with that are no part of the first party's name.
const LEAD = /^(?:(?:Is|Was|Are|Has|Have|Did|Does|Do|What|What['’]s|Who|Who['’]s|Which|When|Where|How|Why|Find|Get|Show|Pull|Give|Tell|Look|Check|Please|Can|Could|Would|The|For|In|On|Of|About|Up|Me|Us|You|Status|Docket|Dockets|Case|Number|Judge|And|Also|See|Re|Regarding),? )+/;

/**
 * The case a message asks the docket of by name, when it writes no docket number: "What is the docket number for
 * Alder Corp. v. Birch LLC in S.D.N.Y.?", "Is In re Cedar Holdings still pending?". Null when the message is not
 * about a docket or names no case: a question on what a decision held is not one.
 */
export function docketCaseAsked(written: string): { name: string; year?: number } | null {
  const text = written.replace(/\s+/g, " ");
  if (!ASKS_DOCKET.test(text)) return null;
  const m = CASE_NAME.exec(text);
  if (!m) return null;
  const trim = (party: string) => party.replace(/[\s,.;:?!'’-]+$/, "").replace(/ (?:of|the|and|for|de|la|ex rel)$/, "");
  const first = m[1] ? trim(m[1].replace(LEAD, "")) : "";
  const name = m[3] ? `In re ${trim(m[3])}` : first && m[2] ? `${first} v. ${trim(m[2])}` : "";
  if (name.replace(/^In re /, "").replace(/ v\. /, "").length < 3) return null;
  const year = /\b(?:filed|from|in|of)\s+(?:in\s+)?((?:19|20)\d{2})\b/.exec(text)?.[1];
  return { name, ...(year ? { year: Number(year) } : {}) };
}

const TYPE = "(?:cv|cr|md|mc|mj|bk|ap|po|sw|misc|civ|crim)";
// "1:20-cv-03010", "20-cv-3010", "2:19-bk-12345-ABC", "20-1234-cv", "CV 20-3010": the case type is what tells a docket number from a date or a statute.
const TYPED = new RegExp(String.raw`(?<![\w-])(?:(?:\d{1,2}:)?\d{2}-?${TYPE}-?\d{1,7}(?:-[A-Za-z]{2,4}){0,3}|\d{2}-\d{1,7}-${TYPE}|${TYPE}[- ]\d{2}-\d{1,7})(?![\w])`, "gi");
// "No. 22-451", "Docket No. 21-16506", "Nos. 21-16506, 21-16695": a bare year and sequence counts only when it is called a number.
const CALLED = /(?:\b(?:docket|case|appeal|civil action|cause)\s+(?:nos?\.?|numbers?|#)|\bNos?\.)\s*((?:\d{1,2}:)?\d{2}-\d{1,7}(?:(?:,\s*|\s+and\s+|,\s+and\s+)(?:\d{1,2}:)?\d{2}-\d{1,7})*)(?![\w-])/gi;
// "ECF No. 45-2", "Pub. L. No. 94-553", "Exhibit No. 12-3": numbers of other things.
const OTHER_NUMBER = /(?:ECF|Dkt\.?|Doc\.?|Document|L\.|Rep\.|Order|Exhibit|Exh?\.|Patent|Interrogator(?:y|ies)|Requests?|Production|Bates|Claims?|Policy|Stat\.|Reg\.|Serial|Application|Account|Invoice|Rule|Form|Opinion|Bulletin|Release|Ruling|Proc\.)\s*$/i;

/** True when a docket number is written with its case type ("cv", "bk"): one that finding nothing for is worth saying. */
export const docketNumberTyped = (number: string): boolean => /[a-z]{2}/i.test(number);

/** The federal docket numbers written in a text, in order, each once; at most `max`. */
export function docketNumbersIn(written: string, max = 2): string[] {
  // A pasted PDF writes its hyphens as dashes or non-breaking hyphens.
  const text = written.replace(/[\u2010-\u2015]/g, "-");
  const called = [...text.matchAll(CALLED)].flatMap((m) => {
    if (/^nos?\./i.test(m[0]) && OTHER_NUMBER.test(text.slice(Math.max(0, m.index - 16), m.index))) return [];
    return [...m[1]!.matchAll(/(?:\d{1,2}:)?\d{2}-\d{1,7}/g)].map((n, i) => ({ at: m.index + i, number: n[0] }));
  });
  const found = [...[...text.matchAll(TYPED)].map((m) => ({ at: m.index, number: m[0] })), ...called].sort((a, b) => a.at - b.at);
  const out: string[] = [];
  for (const f of found) {
    const key = f.number.toLowerCase();
    if (!out.some((o) => o.toLowerCase() === key)) out.push(f.number);
    if (out.length === max) break;
  }
  return out;
}
