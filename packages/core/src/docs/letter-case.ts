/*
 * Format > Text > Capitalization, as Google Docs has it: lowercase, UPPERCASE and Title Case. A word may be split
 * over pieces of text formatted apart ("**in**demnity"), so the pieces of one run are read as one text.
 */

export type LetterCase = "lower" | "upper" | "title";

const LETTER = /[\p{L}\p{N}\p{M}]/u;
const APOSTROPHE = /['\u2019]/;

/** A small Roman numeral, as clauses are numbered with: "ii", "IV", "xxi". */
const ROMAN = "(?=[ivx])x{0,3}(?:ix|iv|v?i{0,3})";
/** "(a)" and "(ii)": a reference, not a word. */
const REFERENCE = new RegExp(`(?<=\\()(?:\\p{L}|${ROMAN})(?=\\))`, "giu");
/** "IV" on its own in a heading typed in capitals. */
const NUMERAL = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}'\u2019])${ROMAN}(?![\\p{L}\\p{N}\\p{M}])`, "giu");

/** One capital at the start of a word: "ß" and the "ﬁ" of a PDF take two letters, and only the first is a capital. */
function raised(ch: string): string {
  const [first = "", ...rest] = [...ch.toUpperCase()];
  return first + rest.join("").toLowerCase();
}

/** Whether a text is typed all in capitals, so a title brings it down to one a word. */
export const allCapitals = (text: string): boolean => !/\p{Ll}/u.test(text);

/**
 * The pieces of one run of text in another case, as many as there were. Title Case raises each word's first letter
 * and leaves the rest as they are ("Acme LLC" stays), unless what's given has no small letter at all (`shouted`): a
 * heading typed in capitals comes down to one capital a word, its Roman numerals as they are. A lone letter or a
 * numeral in parentheses is a reference, not a word: "Section 2(a)(ii)" keeps both. `before` is the character the run
 * follows: a selection that starts inside a word doesn't start a word.
 */
export function changeCase(pieces: readonly string[], to: LetterCase, before = "", shouted = allCapitals(pieces.join(""))): string[] {
  if (to === "lower") return pieces.map((p) => p.toLowerCase());
  if (to === "upper") return pieces.map((p) => p.toUpperCase());
  const whole = pieces.join("");
  const kept = new Set<number>();
  for (const pattern of shouted ? [REFERENCE, NUMERAL] : [REFERENCE])
    for (const match of whole.matchAll(pattern))
      if (match.index > 0 || !LETTER.test(before)) for (let i = 0; i < match[0].length; i++) kept.add(match.index + i);
  let inWord = LETTER.test(before);
  let at = 0;
  return pieces.map((piece) => {
    let out = "";
    for (const ch of piece) {
      if (LETTER.test(ch)) {
        out += kept.has(at) ? ch : !inWord ? raised(ch) : shouted ? ch.toLowerCase() : ch;
        inWord = true;
      } else {
        out += ch;
        // The s of "tenant's" doesn't start a word.
        inWord = inWord && APOSTROPHE.test(ch);
      }
      at += ch.length;
    }
    return out;
  });
}
