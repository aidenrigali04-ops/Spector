/*
 * Spelling in a document (M4 Task 18, docs/phases/m4-docs.md): which words of a paragraph are checked, and the
 * forms they're checked and remembered in. The checking itself is the browser's: a worker with a US English
 * dictionary, Spector's legal words (LEGAL_WORDS) and the firm's own (table firm_words).
 *
 * A legal document is full of things no dictionary has and no reader would call a misspelling, so the tokenizer
 * leaves out:
 * - anything with a digit in it (§ 1983, 2d, 10-K, 3rd), so a citation's volume, series and page;
 * - web addresses and email addresses;
 * - dotted abbreviations (U.S., e.g., N.D. Cal., memo.docx) and file names;
 * - acronyms in capitals (LLC, NDA, LLCs) and single letters (the "S." of "S. Ct.", a list's "(b)");
 * - roman numerals as a list counts them: "(iv)", "iv." and "iv)";
 * - reporter citations whole: a volume, the reporter's abbreviations and a page, as "127 S. Ct. 1955" or
 *   "12 F. Supp. 2d 345".
 * Everything else is a word: letters, joined by apostrophes (client's, Ass'n), and split at hyphens and slashes, so
 * each part of "non-movant" or "and/or" is checked.
 */

import { LEGAL_WORDS } from "./legal-words";

export { LEGAL_WORDS };

/** A word to check: its text as written, and where it is in the text it came from. */
export interface SpellWord {
  word: string;
  from: number;
  to: number;
}

const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;
const CHUNK = /\S+/gu;
const LEADING = /^[\p{P}\p{S}]+/u;
const TRAILING = /[\p{P}\p{S}]+$/u;
const DIGIT = /\p{N}/u;
const DOTTED = /[\p{L}\p{M}]\.[\p{L}\p{M}]/u;
const ADDRESS = /:\/\/|^www\.|@|_/iu;
const ACRONYM = /^\p{Lu}{2,}(?:s|['’]s)?$/u;
const ROMAN = /^(?=[ivxlcdm]+$)m{0,4}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/;
/**
 * A reporter citation: a volume, then one or more capitalized abbreviations each ending in a period (a series such
 * as "2d" or "4th" may follow one), then the page, maybe after a section mark.
 */
const CITATION =
  /\b\d{1,4}\s+(?:\p{Lu}[\p{L}']{0,11}\.(?:\s?\d{1,2}(?:d|th|st|nd|rd))?\s*)+(?=§*\s*\d)/gu;

/** The spans of reporter citations in `text`, which no word inside is checked in. */
function citations(text: string): [number, number][] {
  const spans: [number, number][] = [];
  for (const m of text.matchAll(CITATION)) spans.push([m.index, m.index + m[0].length]);
  return spans;
}

/**
 * The words of `text` to check, in order. `text` is one paragraph's (or one line's) plain text; whatever isn't text
 * in it, a chip or a footnote's mark, should come as a space.
 */
export function spellWords(text: string): SpellWord[] {
  const out: SpellWord[] = [];
  const cited = citations(text);
  let c = 0;
  for (const chunk of text.matchAll(CHUNK)) {
    const lead = LEADING.exec(chunk[0])?.[0].length ?? 0;
    const core = chunk[0].slice(lead).replace(TRAILING, "");
    if (!core || DIGIT.test(core) || DOTTED.test(core) || ADDRESS.test(core)) continue;
    const start = chunk.index + lead;
    for (const m of core.matchAll(WORD)) {
      const word = m[0];
      const from = start + m.index;
      const to = from + word.length;
      while (c < cited.length && cited[c]![1] <= from) c++;
      if (c < cited.length && cited[c]![0] <= from) continue;
      if (word.length < 2 || ACRONYM.test(word)) continue;
      if (ROMAN.test(word) && (text[from - 1] === "(" || text[to] === ")" || text[to] === "."))
        continue;
      out.push({ word, from, to });
    }
  }
  return out;
}

/** A word as the dictionary is asked about it: a typographer's apostrophe as a plain one. */
export function spellForm(word: string): string {
  return word.replace(/’/g, "'");
}

/** A word as it's remembered, ignored or matched against the firm's words: whatever its case or apostrophe. */
export function spellKey(word: string): string {
  return spellForm(word).toLowerCase();
}

/** Whether `word` can be added to the firm's dictionary: one word of 1 to 64 characters, as table firm_words holds. */
export function isFirmWord(word: string): boolean {
  const w = word.trim();
  return w.length >= 1 && w.length <= 64 && !/\s/u.test(w);
}

/** At most this many suggestions are offered for a misspelling, in its menu and in the Spell check card. */
export const MAX_SUGGESTIONS = 5;
