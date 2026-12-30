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
  const before = /^[\p{L}\p{N}]/u.test(first) ? "(?<![\\p{L}\\p{N}])" : "";
  const after = /[\p{L}\p{N}]$/u.test(words.at(-1)!) ? "(?![\\p{L}\\p{N}])" : "";
  const found = new RegExp(`${before}${pattern}${after}`, opts.anyCase ? "iu" : "u").exec(source);
  return found ? found[0].replace(/\s+/g, " ").trim() : null;
}

/** How many words a quotation has: a run with a letter or a figure in it. */
export function quotedWordCount(quote: string): number {
  return quote.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** One word as a pattern: a straight or curly quote stands for either, and so does any hyphen or dash. */
function asPrinted(word: string): string {
  return word
    .replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")
    .replace(/['‘’]/g, "['‘’]")
    .replace(/["“”]/g, "[\"“”]")
    .replace(/[-‐-―]/g, "[\\-‐-―]");
}
