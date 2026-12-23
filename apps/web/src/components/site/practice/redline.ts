/*
 * The business law headline as a redline: the word it has, the one suggested in its place, and what became of the last
 * suggestion. A word keeps its id wherever it goes, so the page can slide it from the margin of a suggestion into the line.
 */

export interface Word {
  id: number;
  text: string;
}

export interface Redline {
  has: Word;
  /** The suggestion that stands, if one does. */
  takes: Word | null;
  last: "accepted" | "rejected" | null;
  /** What Undo goes back to. */
  before: Redline | null;
  /** The next word's id. */
  next: number;
}

/** The longest word that still fits on the headline's line. */
export const LONGEST = 12;

export const FIRST: Redline = { has: { id: 1, text: "kills" }, takes: { id: 2, text: "closes" }, last: null, before: null, next: 3 };

/** Letters, and what can stand inside a word or between two. A space can end it only while it's being typed. */
export const tidy = (typed: string) =>
  typed
    .replace(/[^\p{L}\p{M}\s’'-]/gu, "")
    .replace(/\s+/g, " ")
    .trimStart()
    .slice(0, LONGEST);

export function type(r: Redline, typed: string): Redline {
  const text = tidy(typed);
  if (r.takes) return { ...r, takes: { ...r.takes, text } };
  if (!text) return r;
  return { has: r.has, takes: { id: r.next, text }, last: null, before: null, next: r.next + 1 };
}

const said = (r: Redline) => r.takes?.text.trim() ?? "";

export function accept(r: Redline): Redline {
  return r.takes && said(r) ? { ...r, has: { id: r.takes.id, text: said(r) }, takes: null, last: "accepted", before: r } : r;
}

export function reject(r: Redline): Redline {
  return r.takes ? { ...r, takes: null, last: "rejected", before: r } : r;
}

export function undo(r: Redline): Redline {
  return r.before ?? r;
}

/** The line under the field, which is also what a screen reader hears. */
export function status(r: Redline): string {
  if (r.last === "accepted") return `Accepted. It ${r.has.text} the deal.`;
  if (r.last === "rejected") return `Rejected. It still ${r.has.text} the deal.`;
  return said(r) ? `“${said(r)}” is only a suggestion until you accept it.` : `Type the word that should replace “${r.has.text}”.`;
}
