/** Escapes text placed inside an attribute of a prompt tag. */
export function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/** Any run of whitespace and Unicode format characters (zero-width, bidi, soft hyphen): invisible to a reader. */
const GAP = "[\\s\\p{Cf}]*";
/** "<" and its look-alikes (full-width, small form), raw or already encoded as an entity. */
const OPENER = "(<|\\uFF1C|\\uFE64|&(?:lt|#0*60|#x0*3c);)";
/** "/" and the full-width solidus. */
const SLASH = "[/\\uFF0F]?";
/** A tag name with format characters allowed between its letters (a zero-width character inside the name reads as nothing). */
const loose = (tag: string) => [...tag].map((ch) => ch.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("\\p{Cf}*");

/**
 * Escapes text so it cannot open or close the tags that wrap it. Text is data: an opinion, a snippet or a
 * brief's proposition that contains "</opinion>" must not be able to speak outside its wrapper, whatever is
 * written between "<" and the name (whitespace or a Unicode format character), whether the "<" is a
 * full-width look-alike, and whether it is already an entity ("&lt;/opinion>" would read like this escaper's
 * own output). Format characters inside such a tag-like run are dropped and its opener is escaped: a raw or
 * look-alike "<" becomes "&lt;", an entity's "&" becomes "&amp;".
 *
 * Every other character is left exactly as written, so a quote copied from the wrapped text still matches the
 * source verbatim (the support auditor's quote, a document quote, a fact's quote).
 */
export function escapeText(s: string, tags: readonly string[]): string {
  const re = new RegExp(`${OPENER}(${GAP}${SLASH}${GAP}(?:${tags.map(loose).join("|")}))(?![\\p{L}\\p{N}_])`, "giu");
  return s.replace(re, (_m, opener: string, rest: string) => {
    const escaped = opener.startsWith("&") ? `&amp;${opener.slice(1)}` : "&lt;";
    return escaped + rest.replace(/\p{Cf}/gu, "");
  });
}
