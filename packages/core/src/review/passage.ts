/**
 * Finding a quote on a page (track D, slice 6). Offsets are in the page's own text, UTF-16 code units, start
 * inclusive and end exclusive: the convention every span and link already uses. Browser-safe.
 *
 * A quote matches when its characters are the page's, with two allowances: any run of whitespace matches any other
 * (a line break in the page is a space in the quote), and a letter with its accent matches however each side wrote
 * it (one character, or a letter followed by a combining mark, as PDFs often keep them).
 */

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `text` in composed form, with where each of its code units came from in the original. */
function composed(text: string): { text: string; from: number[]; to: number[] } {
  let out = "";
  const from: number[] = [];
  const to: number[] = [];
  // A base character with the combining marks that follow it composes as one unit.
  for (const m of text.matchAll(/[^\p{M}]\p{M}*|\p{M}+/gu)) {
    const piece = m[0].normalize("NFC");
    const start = m.index;
    const end = start + m[0].length;
    for (let i = 0; i < piece.length; i++) {
      from.push(start);
      to.push(end);
    }
    out += piece;
  }
  return { text: out, from, to };
}

/** Every place `quote` is in `text`, in reading order, never overlapping. Empty when it isn't there. */
export function locateOccurrences(text: string, quote: string): { start: number; end: number }[] {
  const parts = quote.normalize("NFC").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [];
  const page = composed(text);
  const found: { start: number; end: number }[] = [];
  for (const m of page.text.matchAll(new RegExp(parts.map(escapeRegExp).join("\\s+"), "gu"))) {
    if (m[0].length === 0) continue;
    found.push({ start: page.from[m.index]!, end: page.to[m.index + m[0].length - 1]! });
  }
  if (found.length > 0) return found;
  // Some scripts compose without combining marks (Hangul's letters into syllables), which the map above doesn't
  // follow. The words as written, whitespace aside, are still looked for in the text as written.
  const raw = quote.trim().split(/\s+/).filter(Boolean);
  for (const m of text.matchAll(new RegExp(raw.map(escapeRegExp).join("\\s+"), "gu"))) {
    if (m[0].length > 0) found.push({ start: m.index, end: m.index + m[0].length });
  }
  return found;
}

/** The first place `quote` is in `text`, or null. */
export function locateQuote(text: string, quote: string): { start: number; end: number } | null {
  return locateOccurrences(text, quote)[0] ?? null;
}

/** A few words either side of a passage, so one occurrence can be told from another. */
export function passageContext(text: string, at: { start: number; end: number }, chars = 60): { before: string; quote: string; after: string } {
  const squash = (s: string) => s.replace(/\s+/g, " ");
  const cutBefore = at.start > chars;
  const cutAfter = at.end + chars < text.length;
  // A cut never lands inside a word: the cut side keeps whole words only (unless that would leave nothing).
  const whole = (s: string, kept: RegExp) => (kept.exec(s)?.[1] ?? s);
  const before = squash(text.slice(Math.max(0, at.start - chars), at.start));
  const after = squash(text.slice(at.end, at.end + chars));
  return {
    before: cutBefore ? `…${whole(before, /^\S*\s(.*\S.*)$/).trimStart()}` : before.trimStart(),
    quote: squash(text.slice(at.start, at.end)),
    after: cutAfter ? `${whole(after, /^(.*\S.*)\s\S*$/).trimEnd()}…` : after.trimEnd(),
  };
}
