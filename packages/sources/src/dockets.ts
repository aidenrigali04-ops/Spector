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
  /\b(?:dockets?|case (?:number|no\.?|#)|civil action (?:number|no\.?)|cause (?:number|no\.?)|(?:who|which)(?: is| was|['’]s)? (?:the )?(?:judge|magistrate)|judge (?:is |was )?(?:assigned|presiding|handling)|assigned judge|judge (?:in|on|for|of)|when was [^?!]{0,80}? (?:filed|closed|terminated|dismissed)|(?:still|currently) (?:pending|open|active)|(?:been|was|is)(?: [^?!]{0,80}?)? (?:closed|terminated)|status of (?:the |this |that )?(?:case|lawsuit|suit|appeal|action|matter))\b/gi;
/** How far from the case's name the words that ask for a docket may stand, with no question ending between. */
const NEAR = 120;
const VERSUS = /\s(?:v|vs)\.?\s|\bin re:?\s/gi;
// Words that join the words of a party's name ("Bank of Alder", "Elm & Fir").
const JOIN = /^(?:of|the|and|for|de|la|del|&|ex|rel\.?)$/i;
// What follows a comma inside a party's name ("Cedar Holdings, Inc."); any other comma ends the name.
const SUFFIX = /^(?:inc|llc|l\.l\.c|ltd|corp|co|l\.?p|llp|l\.l\.p|n\.?a|jr|sr|plc|p\.?c|s\.?a|et|al|ii|iii|iv)\.?$/i;
// A word whose full stop does not end the sentence: an initial, "U.S.", "Corp.".
const ABBREVIATED =
  /^(?:[A-Za-z]|[A-Za-z]\.[A-Za-z.]*|corp|inc|co|cos|ltd|bros|mfg|ins|sys|am|ass['’]?n|assoc|dep['’]?t|div|dist|univ|int['’]?l|nat['’]?l|mut|sav|fed|gen|elec|tel|ry|st|mt|ft|dr|mr|mrs|ms|jr|sr|no|indus|servs?|grp|hosp|auth|comm['’]?n|cnty|twp|bd|educ|ctr|mgmt|prods?|props?|al|rel)\.$/i;
// Words of the question around a name that are no part of it.
const AFTER = /^(?:in|on|at|is|was|are|has|have|had|been|still|currently|filed|from|pending|open|closed|terminated|dismissed|docket|dockets|case|number|judge|status|please|thanks|thank|who|what|when|where|which|how|bankruptcy|appeal|lawsuit)$/i;
const BEFORE = new Set(
  "is was are has have had did does do what what's what’s who who's who’s which when where how why find get show pull give tell look check please can could would the for in on of about up me us you status docket dockets case number judge and also see re regarding under per with that if whether because since after before by to from at as but so i we my our need want any there called named styled captioned".split(" "),
);
// A court written after a name with no comma: "Alder v. Birch SDNY", "… S.D.N.Y.".
const COURT_AFTER = /^(?:[NSEWMC]\.D\.|D\.[A-Z]|[NSEWMC]D[A-Z]{2,4}$|D[A-Z]{2,3}$)/;
const named = (w: string) => /^[A-Z0-9&]/.test(w) || /^[a-z]+[A-Z]/.test(w);
const UNITED_STATES = /^(?:U\.? ?S\.?(?: ?A\.?)?|United States of America)$/i;

/** The party's name at the start of `after`, and how many of its characters it takes. */
function partyAfter(after: string, shouting: boolean): { name: string; length: number } {
  const tokens = after.split(" ").slice(0, 14);
  const capitals = named(tokens[0] ?? "");
  const fits = (w: string) => (capitals ? named(w) : w.length > 0 && !AFTER.test(w));
  const core = (t: string) => t.replace(/[?!;:)"”]+$/, "").replace(/,$/, "");
  const out: string[] = [];
  let length = 0;
  for (let k = 0; k < tokens.length; k += 1) {
    const token = tokens[k]!;
    const bare = token.replace(/[?!;:)"”]+$/, "");
    const word = core(token);
    const next = core(tokens[k + 1] ?? "");
    if ((!capitals || shouting || /^[a-z]/.test(word)) && AFTER.test(word)) break;
    if (JOIN.test(word) ? !fits(next) && !JOIN.test(next) : !fits(word)) break;
    if (k > 0 && COURT_AFTER.test(word)) break;
    out.push(word);
    length += token.length + (k > 0 ? 1 : 0);
    if (bare !== token) break;
    if (bare.endsWith(",") && !SUFFIX.test(next)) break;
    if (!bare.endsWith(",") && word.length > 2 && word.endsWith(".") && !ABBREVIATED.test(word) && !JOIN.test(word)) break;
  }
  // "Birch of the": a joining word the name does not go on from.
  while (out.length > 0 && JOIN.test(out[out.length - 1]!)) out.pop();
  return { name: out.join(" "), length };
}

/** The party's name at the end of `before`, and how many of its characters it takes. */
function partyBefore(before: string): { name: string; length: number } {
  const tokens = before.split(" ").slice(-14);
  const capitals = named(tokens[tokens.length - 1] ?? "");
  const out: string[] = [];
  for (let k = tokens.length - 1; k >= 0; k -= 1) {
    const token = tokens[k]!;
    const word = token.replace(/,$/, "");
    if (/[?!;:]$/.test(token)) break;
    if (token.endsWith(",") && !SUFFIX.test(out[0] ?? "")) break;
    if (out.length > 0 && !token.endsWith(",") && word.length > 2 && word.endsWith(".") && !ABBREVIATED.test(word)) break;
    if (capitals ? !named(word) && !JOIN.test(word) : BEFORE.has(word.toLowerCase()) && !/^(?:of|and)$/i.test(word)) break;
    if (!capitals && out.length === 6) break;
    out.unshift(token);
  }
  // "Docket for Alder v. Birch": the question's own words before the name go.
  while (out.length > 0 && (BEFORE.has(out[0]!.replace(/,$/, "").toLowerCase()) || JOIN.test(out[0]!))) out.shift();
  return { name: out.join(" "), length: out.join(" ").length };
}

/**
 * The case a message asks the docket of by name, when it writes no docket number: "What is the docket number for
 * Alder Corp. v. Birch LLC in S.D.N.Y.?", "Is In re Cedar Holdings still pending?", "judge in alder v. birch".
 * `written` is the name as the message has it (with its spaces single). Null when the message names no case or
 * asks no docket of it: a question on what a decision held is not one, and neither is a question about a
 * decision with a word about a docket in another sentence.
 */
export function docketCaseAsked(message: string): { name: string; written: string; year?: number } | null {
  const text = message.slice(0, 6_000).replace(/\s+/g, " ").trim();
  const asks = [...text.matchAll(ASKS_DOCKET)].map((m) => [m.index, m.index + m[0].length] as const);
  if (asks.length === 0) return null;
  const shouting = text === text.toUpperCase();
  const trim = (party: string) => {
    const t = party.replace(/[\s,.;:?!'’-]+$/, "");
    return UNITED_STATES.test(t) || UNITED_STATES.test(`${t}.`) ? "United States" : t;
  };
  for (const m of text.matchAll(VERSUS)) {
    const inRe = /^in re/i.test(m[0]);
    const from = m.index + m[0].length;
    const second = partyAfter(text.slice(from, from + 200), shouting);
    const first = inRe ? { name: "", length: 0 } : partyBefore(text.slice(Math.max(0, m.index - 200), m.index));
    const [a, b] = [trim(first.name), trim(second.name)];
    if (b.length < 2 || (!inRe && a.length < 2)) continue;
    const start = inRe ? m.index : m.index - first.length;
    const end = from + second.length;
    // The words that ask for a docket stand by the name, in its sentence.
    const near = asks.some(([s, e]) => {
      const gap = e <= start ? text.slice(e, start) : s >= end ? text.slice(end, s) : "";
      return gap.length <= NEAR && !/[?!]/.test(gap.replace(/[?!]\s*$/, e <= start ? "$&" : ""));
    });
    if (!near) continue;
    const year = /\b(?:filed|from|in)\s+(?:in\s+)?((?:19|20)\d{2})\b/.exec(text)?.[1];
    return { name: inRe ? `In re ${b}` : `${a} v. ${b}`, written: text.slice(start, end), ...(year ? { year: Number(year) } : {}) };
  }
  return null;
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
