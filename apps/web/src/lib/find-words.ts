/*
 * What somebody looks for in records goes from page to page after the "#": /matters/…/records/…?p=4#find=lumbar%20strain.
 * A browser never sends that part, so the words are in no address a server logs, and in no referrer.
 */

/** As many characters as a search reads (RECORD_SEARCH_MAX in @spector/db). */
export const FIND_MAX = 200;

/** No longer than a search reads, and cut after a whole word: a page doesn't say half of one. */
const cut = (words: string): string => (words.length > FIND_MAX ? words.slice(0, FIND_MAX + 1).replace(/\S+$/, "") || words.slice(0, FIND_MAX) : words);

/** Without the spaces around it, no longer than a search reads, and without half a character that no address can hold. */
const tidy = (words: string): string => cut(words.replace(/\p{Cs}/gu, "").trim()).replace(/\p{Cs}/gu, "").trim();

/** The end of an address that carries the words; nothing for none. */
export function findHash(words: string): string {
  const w = tidy(words);
  return w ? `#find=${encodeURIComponent(w)}` : "";
}

/** The words an address's end carries; none when it carries something else. */
export function wordsIn(hash: string): string {
  const carried = /^#find=(.+)$/.exec(hash)?.[1];
  if (!carried) return "";
  try {
    return tidy(decodeURIComponent(carried));
  } catch {
    return "";
  }
}

export interface Span {
  start: number;
  end: number;
}

/** A stretch of a page's text cut where the words found begin and end. */
export function cutAtFinds(text: string, spans: Span[], from = 0, to = text.length): { text: string; found: boolean }[] {
  const parts: { text: string; found: boolean }[] = [];
  let at = from;
  for (const s of spans) {
    const start = Math.max(s.start, at);
    const end = Math.min(s.end, to);
    if (start >= end) continue;
    if (start > at) parts.push({ text: text.slice(at, start), found: false });
    parts.push({ text: text.slice(start, end), found: true });
    at = end;
  }
  if (at < to) parts.push({ text: text.slice(at, to), found: false });
  return parts;
}

/** The page with the words before this one and the one after it, going round at the ends; null when there's no other. */
export function pagesAround(pages: number[], page: number): { previous: number; next: number } | null {
  const others = pages.filter((p) => p !== page);
  if (others.length === 0) return null;
  return {
    previous: others.filter((p) => p < page).at(-1) ?? others.at(-1)!,
    next: others.find((p) => p > page) ?? others[0]!,
  };
}
