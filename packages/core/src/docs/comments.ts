/*
 * Comments on a document, as Google Docs has them: a thread on a stretch of the text, with replies, resolved
 * when done. The text is the editor's (text-index.ts in the web app): each text block one line, joined by "\n".
 *
 * A thread remembers what it's on by the text it quoted and a little of the text on each side, with where it
 * was as a hint (`CommentAnchor`), not by a mark in the document: anyone who can read the document may comment,
 * while one person at a time edits it. findAnchor finds that text again in the text as it is now: the quote
 * where its surroundings match best, the nearest to where it was on a tie. The editor that's editing keeps
 * each thread on its text as it changes, and writes the anchors back after a save; a quote that's gone
 * entirely leaves its thread in the comment list, on no text.
 *
 * The limits are the database's too (supabase/migrations/…_document_comments.sql). Change them together.
 */

/** What a thread is on: the text it quoted, the text either side of it, and where that was. */
export interface CommentAnchor {
  quote: string;
  prefix: string;
  suffix: string;
  /** Where the quote started and ended in the text, when the anchor was made. */
  from: number;
  to: number;
}

/** How much of the text either side of a quote an anchor keeps. */
export const ANCHOR_CONTEXT = 32;
/** The longest quote a thread may be on. */
export const MAX_COMMENT_QUOTE = 10_000;
/** The longest comment or reply. */
export const MAX_COMMENT_LENGTH = 5_000;
/** The most replies a thread takes. */
export const MAX_COMMENT_REPLIES = 200;
/** The reactions a comment may have, in the picker's order. */
export const COMMENT_REACTIONS = ["👍", "❤️", "😂", "🎉", "👀", "✅"] as const;
export type CommentReaction = (typeof COMMENT_REACTIONS)[number];

export function isCommentReaction(value: string): value is CommentReaction {
  return (COMMENT_REACTIONS as readonly string[]).includes(value);
}

/*
 * The halves of a character written in two UTF-16 units (an emoji). A half alone can't be stored: JSON can't
 * carry it, so the database refuses the anchor.
 */
const isHigh = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;
const isLow = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;
/** Whether text[at - 1] and text[at] are one character's two halves. */
const splits = (text: string, at: number) => isHigh(text.charCodeAt(at - 1)) && isLow(text.charCodeAt(at));

/** The anchor for text[from, to): null for nothing, or more than a thread may quote. */
export function anchorAt(text: string, from: number, to: number): CommentAnchor | null {
  if (from < 0 || to > text.length || to <= from || to - from > MAX_COMMENT_QUOTE) return null;
  // The context is cut at whole characters: a cut through an emoji leaves the half outside it off.
  let start = Math.max(0, from - ANCHOR_CONTEXT);
  if (start > 0 && start < from && splits(text, start)) start++;
  let end = Math.min(text.length, to + ANCHOR_CONTEXT);
  if (end > to && splits(text, end)) end--;
  return { quote: text.slice(from, to), prefix: text.slice(start, from), suffix: text.slice(to, end), from, to };
}

/** How many characters at the end of `a` and `b` agree. */
function sameEnd(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

/** How many characters at the start of `a` and `b` agree. */
function sameStart(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/** The most places a quote is looked for: a word quoted thousands of times picks among the first. */
const MAX_CANDIDATES = 2_000;

/**
 * Where an anchor's quote is in `text` now: of every place the quote is, the one whose surroundings match the
 * anchor's best, the nearest to where it was on a tie. Null when the quote isn't in the text any more.
 */
export function findAnchor(
  text: string,
  anchor: CommentAnchor,
): { from: number; to: number } | null {
  const { quote } = anchor;
  if (!quote) return null;
  let best: { from: number; score: number; distance: number } | null = null;
  let at = text.indexOf(quote);
  for (let seen = 0; at >= 0 && seen < MAX_CANDIDATES; seen++) {
    const before = text.slice(Math.max(0, at - anchor.prefix.length), at);
    const after = text.slice(at + quote.length, at + quote.length + anchor.suffix.length);
    const score = sameEnd(before, anchor.prefix) + sameStart(after, anchor.suffix);
    const distance = Math.abs(at - anchor.from);
    if (!best || score > best.score || (score === best.score && distance < best.distance))
      best = { from: at, score, distance };
    at = text.indexOf(quote, at + 1);
  }
  return best ? { from: best.from, to: best.from + quote.length } : null;
}

/** Whether two anchors say the same: an editor writes back only those that changed. */
export function sameAnchor(a: CommentAnchor, b: CommentAnchor): boolean {
  return (
    a.quote === b.quote &&
    a.prefix === b.prefix &&
    a.suffix === b.suffix &&
    a.from === b.from &&
    a.to === b.to
  );
}

/** A card in the margin: where its text is, and how tall it is. */
export interface CardSpot {
  top: number;
  height: number;
}

/**
 * Where each card in the margin goes, in the order given (the order of their text): each beside its text,
 * pushed down so none overlaps the one before. The active card (an index, or null) sits exactly beside its
 * text, the ones above it pushed up to make room, as Google Docs does; none goes above the top.
 */
export function stackCards(cards: readonly CardSpot[], active: number | null, gap = 8): number[] {
  if (!cards.length) return [];
  const tops = cards.map((card) => card.top);
  const down = (start: number) => {
    for (let i = Math.max(start, 1); i < cards.length; i++)
      tops[i] = Math.max(tops[i]!, tops[i - 1]! + cards[i - 1]!.height + gap);
  };
  if (active === null || active < 0 || active >= cards.length) {
    tops[0] = Math.max(0, tops[0] ?? 0);
    down(1);
    return tops;
  }
  down(active + 1);
  for (let i = active - 1; i >= 0; i--)
    tops[i] = Math.min(tops[i]!, tops[i + 1]! - cards[i]!.height - gap);
  if ((tops[0] ?? 0) < 0) {
    tops[0] = 0;
    down(1);
  }
  return tops;
}
