import { loadShelves, type Shelves } from "@/components/site/cites/books";
import { judge, placeToOpen, plainText, type Finding } from "@/components/site/cites/judge";
import { openVolume } from "@/components/site/cites/look";
import { readBrief } from "@/components/site/cites/read";

/*
 * Case citations in the sentence, looked up the way /citations does it: the book and volume are asked of our own
 * server, and the page, the names and the sentence stay in the browser. What the book prints is said, and nothing is
 * ever called made up: a case can be reported under another name.
 */

export interface CaseFound {
  from: number;
  to: number;
  label: string;
}

/** Words of the sentence, not of the case: "Is Roe v. Wade…". "In re" and "The Florida Bar" stay. */
const NOT_ITS_NAME = /^(?:(?:is|are|was|were|does|did|do|has|have|can|could|should|would|will|check|verify|validate|confirm|shepardize|see|under|per|read|find|compare|distinguish|apply|cite|explain|summari[sz]e|what about|how about|and|or|but|so|if|whether|that|why|how|when|what|which)[ ,]+)+(?=\S)/i;

/** Longer than this and it is a brief: checking its citations is a check, not chips. */
export const TOO_LONG_FOR_CASES = 1200;
/** What a citation has to have: a number, a book, a number. Cheap to test before the books are loaded. */
export const MAY_CITE = /\d{1,4} [A-Z][\p{L}.\d ]{0,18}? \d{1,5}/u;

export function casesIn(text: string, shelves: Shelves | null, r: { caret: number; settled: boolean; dismissed: ReadonlySet<string> }): CaseFound[] {
  if (!shelves || text.length > TOO_LONG_FOR_CASES || !MAY_CITE.test(text)) return [];
  return readBrief(text, shelves).flatMap((cite) => {
    if (cite.kind !== "printed" || cite.borrowed) return [];
    const start = cite.name ? cite.nameStart : cite.start;
    const [from, to] = [start + (NOT_ITS_NAME.exec(text.slice(start, cite.start))?.[0].length ?? 0), cite.end];
    if (r.caret > from && (r.settled ? r.caret < to : r.caret <= to)) return [];
    // The court and year are still to come: "925 F.3d 1339 (11th".
    if (!r.settled && r.caret === text.length && /^\s*(?:,\s*[\d\s,–-]*)?(?:\([^)]*)?$/.test(text.slice(to))) return [];
    const label = text.slice(from, to).replace(/\s+/g, " ");
    return r.dismissed.has(label.toLowerCase()) ? [] : [{ from, to, label }];
  });
}

/** ok: it's there. warn: there, with something to correct. problem: the book prints something else. null: can't tell. */
export type CaseState = "ok" | "warn" | "problem" | null;
export interface CaseCheck {
  state: CaseState;
  said: string;
  note: string | null;
  link: Finding["link"];
}

const STATE = { right: "ok", fix: "warn", wrong: "problem", ask: null } as const;

/** Looks one citation up. Null when the words aren't a citation any more. */
export async function checkCase(label: string, now: Date = new Date()): Promise<CaseCheck | null> {
  const [cite] = readBrief(label, await loadShelves());
  if (!cite) return null;
  const place = placeToOpen(cite);
  const finding = judge(cite, place ? await openVolume(place.book, place.volume) : undefined, now);
  return { state: STATE[finding.mark], said: plainText(finding.said), note: finding.notes.map(plainText).join(" ") || null, link: finding.link };
}
