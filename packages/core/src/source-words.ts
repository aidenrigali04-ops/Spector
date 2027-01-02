/**
 * The words of `source` that `quote` copies, as the source prints them, or null when it doesn't hold them. Spacing,
 * curly quotes and kinds of dash may differ, and the case of the first letter, plain or bracketed ("[T]he"); with
 * `anyCase`, every letter's. Only whole words count: "able to pay" is not in "unable to pay". For an opinion, an answer
 * or a letter; a scanned record's page, held to its exact marks and line breaks, has `locateQuote`.
 */
export function sourceWords(source: string, quote: string, opts: { anyCase?: boolean } = {}): string | null {
  const words = quote.trim().replace(/^\[([A-Za-z])\]/, "$1").split(/\s+/).filter(Boolean);
  const first = words[0];
  if (first === undefined || quotedWordCount(quote) === 0) return null;
  const letter = /^[A-Za-z]/.test(first) ? first[0]! : "";
  const opening = letter ? `[${letter.toLowerCase()}${letter.toUpperCase()}]${asPrinted(first.slice(1))}` : asPrinted(first);
  const pattern = [opening, ...words.slice(1).map(asPrinted)].join("\\s+");
  // Whole words only, and the second half of a word broken over two lines ("men-\ntioned") is not a word.
  const before = /^[\p{L}\p{N}]/u.test(first) ? "(?<![\\p{L}\\p{N}])(?<!\\p{L}[\\-‐‑][ \\t]*\\n[ \\t]*)" : "";
  const after = /[\p{L}\p{N}]$/u.test(words.at(-1)!) ? "(?![\\p{L}\\p{N}])(?![\\-‐‑][ \\t]*\\n[ \\t]*\\p{Ll})" : "";
  const found = new RegExp(`${before}${pattern}${after}`, opts.anyCase ? "iu" : "u").exec(source);
  return found ? closeLineBreaks(found[0], quote).replace(/\s+/g, " ").trim() : null;
}

/** Inside a word, where the source may break it over two lines with a hyphen ("men-\ntioned"). */
const LINE_BREAK = "(?:[\\-‐‑][ \\t]*\\n[ \\t]*)?";

/**
 * The source's words with its line-end hyphens undone: "men-\ntioned" is shown as "mentioned" when that is the
 * word the quote has, and "rational-\nbasis" keeps its hyphen.
 */
function closeLineBreaks(found: string, quote: string): string {
  const quoted = quote.toLowerCase();
  return found.replace(/(\p{L}+)([-‐‑])[ \t]*\n[ \t]*(\p{L}+)/gu, (_, a: string, hyphen: string, b: string) =>
    quoted.includes(`${a}${b}`.toLowerCase()) ? `${a}${b}` : `${a}${hyphen}${b}`,
  );
}

/** How many words a quotation has: a run with a letter or a figure in it. */
export function quotedWordCount(quote: string): number {
  return quote.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** One word as a pattern: a straight or curly quote stands for either, and so does any hyphen or dash. */
function asPrinted(word: string): string {
  const chars = [...word];
  return chars
    .map((ch, i) => {
      const next = chars[i + 1];
      // A word the source broke over two lines: the hyphen and the line end may stand between two letters.
      const broken = next !== undefined && /\p{L}/u.test(ch) && /\p{L}/u.test(next) ? LINE_BREAK : "";
      if (/['‘’]/.test(ch)) return "['‘’]";
      if (/["“”]/.test(ch)) return "[\"“”]";
      // A compound the source broke at its own hyphen ("rational-\nbasis").
      if (/[-‐-―]/.test(ch)) return "[\\-‐-―](?:[ \\t]*\\n[ \\t]*)?";
      return ch.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&") + broken;
    })
    .join("");
}
