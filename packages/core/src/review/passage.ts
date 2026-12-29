/**
 * Finding a quote on a page (track D, slice 6). Offsets are in the page's own text, UTF-16 code units, start
 * inclusive and end exclusive: the convention every span and link already uses. Browser-safe.
 *
 * A quote matches when its characters are the page's, with three allowances: any run of whitespace matches any other
 * (a line break in the page is a space in the quote), a letter with its accent matches however each side wrote it
 * (one character, or a letter followed by a combining mark, as PDFs often keep them), and a word that a line breaks in
 * two matches the same word in one piece (`word`).
 */

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const isLetter = (c: string | undefined) => c !== undefined && /[\p{L}\p{M}]/u.test(c);

/**
 * The start of a word after which a hyphen may be the word's own, and leaving it out could make another word of it:
 * "re-signed" and "resigned", "pre-position" and "preposition". One or two letters, or a prefix English also writes
 * with a hyphen.
 */
const MAY_KEEP_HYPHEN = /(?:^|[^\p{L}\p{M}])(?:\p{L}{1,2}|pre|pro|non|mis|dis|sub|out|off|over|under|post|inter|anti|multi|extra|self|counter)$/iu;

/** After "re" the two words are common and unlike ("resigned", "re-signed"), so a break there stands only for itself. */
const RE = /(?:^|[^\p{L}\p{M}])re$/iu;

/**
 * A word of the quote, as a pattern. A word broken at the end of a line stands on the page with a soft hyphen (U+00AD)
 * for the hyphen that was printed there, and nothing says whether the word has one of its own: "medica\u00adtion",
 * "follow\u00adup". So a hyphen in the quote matches it, except after "re", and a quote without one matches only where
 * that can't make another word: between two letters, and not after a start such as "un". A page's printed hyphen is never
 * left out.
 * Beside a digit it's always the word's own (B12 isn't B-12), and between two digits the page keeps it, with the
 * line's end after it.
 */
function word(w: string): string {
  const chars = [...w];
  return chars
    .map((c, i) => {
      const next = chars[i + 1];
      const mayDrop = (before: string | undefined, upTo: number) => isLetter(before) && isLetter(next) && !MAY_KEEP_HYPHEN.test(chars.slice(0, upTo).join(""));
      if ((c === "\u00ad" || c === "-") && isLetter(next) && RE.test(chars.slice(0, i).join(""))) return c;
      if (c === "\u00ad") return mayDrop(chars[i - 1], i) ? "[-\u00ad]?" : "[-\u00ad]";
      if (c === "-") return next === undefined ? "[-\u00ad]" : "[-\u00ad](?:\\n\\s*)?";
      return escapeRegExp(c) + (mayDrop(c, i + 1) ? "\u00ad?" : "");
    })
    .join("");
}

/** The words of a quote, one after another with any whitespace between them. */
const pattern = (words: string[]) => new RegExp(words.map(word).join("\\s+"), "gu");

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
  for (const m of page.text.matchAll(pattern(parts))) {
    if (m[0].length === 0) continue;
    found.push({ start: page.from[m.index]!, end: page.to[m.index + m[0].length - 1]! });
  }
  if (found.length > 0) return found;
  // Some scripts compose without combining marks (Hangul's letters into syllables), which the map above doesn't
  // follow. The words as written, whitespace aside, are still looked for in the text as written.
  const raw = quote.trim().split(/\s+/).filter(Boolean);
  for (const m of text.matchAll(pattern(raw))) {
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
