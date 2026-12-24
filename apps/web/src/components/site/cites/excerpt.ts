import type { Finding, Mark } from "./judge";
import { endsSentence, type Cite, type Place } from "./read";

/*
 * What the list shows of a brief: for each citation, the words that lead up to it, then the citation as written with
 * the pen's marks on it. A short brief comes out whole; a long one is cut to the sentences the citations stand behind.
 */

export interface Excerpt {
  /** The words before the citation, back to the one before it or the start of the paragraph. */
  lead: string;
  /** Some of those words were left out. */
  cut: boolean;
  /** The lead starts a paragraph. */
  opens: boolean;
  /** The citation as written, its name included. */
  words: string;
  /** The full stop or semicolon after it. */
  tail: string;
}

/** What follows a citation in a table of authorities: dots or a tab, then the pages it's on. */
const LISTED = /^[\s,;]*(?:\.[\s.]{3,}|…[\s.…]*|\t[\s.]*)(?:passim|[\divx]+\b)/i;
const LONGEST_LEAD = 260;
const flat = (text: string) => text.replace(/\s+/g, " ");

/** Where to show a citation: where the brief first argues from it, not where its table of authorities lists it. */
function placeShown(text: string, cite: Cite): Place {
  const places = [{ start: cite.nameStart, end: cite.end }, ...cite.again];
  return places.find((p) => !LISTED.test(text.slice(p.end, p.end + 200))) ?? places[0]!;
}

/** The end of `lead`, from the first sentence that fits. */
function lastSentences(lead: string): string {
  const from = lead.length - LONGEST_LEAD;
  let start = -1;
  let last = "";
  for (const { 0: word, index } of lead.matchAll(/\S+/g)) {
    if (index >= from) {
      if (start < 0) start = index;
      if (endsSentence(last) && lead.length - index > 60) return lead.slice(index);
    }
    last = word;
  }
  return lead.slice(Math.max(start, 0));
}

/** One excerpt for each citation, in the order the brief comes to them, with the citation's place in `cites`. */
export function excerpts(text: string, cites: readonly Cite[]): (Excerpt & { of: number })[] {
  const taken = cites.flatMap((c) => [{ start: c.nameStart, end: c.end }, ...c.again]);
  return cites
    .map((cite, of) => ({ of, place: placeShown(text, cite) }))
    .sort((a, b) => a.place.start - b.place.start)
    .map(({ of, place }) => {
      const paragraph = text.lastIndexOf("\n\n", place.start);
      const last = Math.max(0, ...taken.filter((p) => p.end <= place.start).map((p) => p.end));
      const opens = paragraph >= last || last === 0;
      const whole = flat(text.slice(Math.max(last, paragraph, 0), place.start));
      // What the last citation left behind: its full stop, or a parenthesis about it.
      const lead = whole.replace(/^(?:\s*\([^()]*\))*[\s.;,)\]]*/, "").trimEnd();
      const short = lead.length > LONGEST_LEAD ? lastSentences(lead) : lead;
      return { of, lead: short, cut: short !== lead, opens: opens && short === lead, words: flat(text.slice(place.start, place.end)), tail: /^\s?[.;,)\]]*/.exec(text.slice(place.end, place.end + 4))![0].trim() };
    });
}

export interface Piece {
  text: string;
  /** The case's name, set in italics. */
  name?: true;
  /** Struck out, with this written after it; empty when there's no telling what it should be. */
  now?: string;
}

/** A citation's words, cut where the pen corrects them. */
export function pieces(words: string, { name, volume }: Pick<Cite, "name" | "volume">, fixes: Finding["fixes"]): Piece[] {
  const named = name && words.startsWith(name) ? name.length : 0;
  const core = Math.max(named, words.indexOf(String(volume), named));
  const marks: { at: number; end: number; now: string }[] = [];
  for (const { what, was, now } of fixes) {
    const places = [...words.matchAll(new RegExp(`(?<![\\w.])${was.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`, "g"))].map((m) => m.index).filter((at) => at > core && !marks.some((m) => at < m.end && at + was.length > m.at));
    // The court and the year stand in the parenthesis at the end; a page comes before it.
    const at = what === "year" || what === "court" ? places.at(-1) : places[0];
    if (at !== undefined) marks.push({ at, end: at + was.length, now });
  }
  const out: Piece[] = named ? [{ text: words.slice(0, named), name: true }] : [];
  let from = named;
  for (const { at, end, now } of marks.sort((a, b) => a.at - b.at)) {
    if (at > from) out.push({ text: words.slice(from, at) });
    out.push({ text: words.slice(at, end), now });
    from = end;
  }
  if (from < words.length) out.push({ text: words.slice(from) });
  return out;
}

const SAYS: Record<Mark, readonly [one: string, more: string]> = {
  wrong: ["isn’t where the brief says", "aren’t where the brief says"],
  fix: ["needs a correction", "need a correction"],
  ask: ["is for you to look up", "are for you to look up"],
  right: ["is right", "are right"],
};

/** "Of 6 citations, 3 aren't where the brief says, 1 needs a correction, 1 is for you to look up and 1 is right." */
export function tally(marks: readonly Mark[]): string {
  const counted = (["wrong", "fix", "ask", "right"] as const).map((mark) => ({ mark, n: marks.filter((m) => m === mark).length })).filter(({ n }) => n > 0);
  if (marks.length === 1) return `The one citation ${SAYS[marks[0]!][0]}.`;
  if (counted.length === 1) return `${marks.length === 2 ? "Both" : `All ${marks.length}`} citations ${SAYS[counted[0]!.mark][1]}.`;
  const parts = counted.map(({ mark, n }) => `${n} ${SAYS[mark][n === 1 ? 0 : 1]}`);
  return `Of ${marks.length} citations, ${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}.`;
}
