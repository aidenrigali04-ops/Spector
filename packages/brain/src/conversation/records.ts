/**
 * The matter's records in a chat turn (track D, slice 2). The caller finds the pages that match the question
 * (`searchRecordPages`, as the member, so the matter wall decides), and each becomes an excerpt the answer may
 * quote. A quote is kept only where code finds it on that excerpt, and its place on the page is then exact.
 */

/** A page (or the part of a long page around the question's words) the answer may quote. */
export interface RecordExcerpt {
  /** `r1`, `r2`…: what the answer cites. */
  ref: string;
  matterId: string;
  fileId: string;
  fileName: string;
  page: number;
  /** "low_confidence": the page was hard to read, so a point resting on it says so. */
  quality: "ok" | "low_confidence";
  text: string;
  /** Where `text` starts in the page's stored text. */
  offset: number;
}

/** The most pages a turn quotes from, and the most characters of one page it is given. */
export const RECORD_EXCERPTS_MAX = 6;
export const RECORD_EXCERPT_CHARS = 3_000;

/** Words too common to place a passage by (search ignores them too). */
const STOP_WORDS = new Set(
  "about above after again also been before being below between both could does doing down during each from further have having here into itself just more most only other over same should some such than that their them then there these they this those through under until very were what when where which while will with would your".split(" "),
);

const words = (s: string) => [
  ...new Set(
    s
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 3 && !STOP_WORDS.has(w)),
  ),
];

/** Where each word is on the page (at most this many places a word, so a long page stays cheap). */
const HITS_PER_WORD = 50;

/** The start of the window that holds the most of the question's words, the earliest of equals; 0 with none. */
function bestWindowStart(lower: string, asked: readonly string[], chars: number): number {
  const hits = asked.map((w) => {
    const at: number[] = [];
    for (let i = lower.indexOf(w); i >= 0 && at.length < HITS_PER_WORD; i = lower.indexOf(w, i + w.length)) at.push(i);
    return at;
  });
  const lead = Math.floor(chars / 3);
  let best = { start: 0, count: 0 };
  for (const h of hits.flat().sort((a, b) => a - b)) {
    const start = Math.max(0, h - lead);
    const count = hits.filter((at) => at.some((i) => i >= start && i < start + chars)).length;
    if (count > best.count) best = { start, count };
  }
  return best.start;
}

/**
 * The excerpts for a turn: each page whole when it is short, else the window that holds the most of the question's
 * words (common words left out), on a word boundary where it can be.
 */
export function recordExcerpts(
  pages: readonly { matterId: string; fileId: string; fileName: string; pageNo: number; quality: "ok" | "low_confidence"; text: string }[],
  question: string,
  max = RECORD_EXCERPTS_MAX,
  chars = RECORD_EXCERPT_CHARS,
): RecordExcerpt[] {
  const asked = words(question);
  return pages.slice(0, max).map((p, i) => {
    let offset = 0;
    if (p.text.length > chars) {
      const lower = p.text.toLowerCase();
      offset = Math.min(bestWindowStart(lower, asked, chars), p.text.length - chars);
      const space = p.text.lastIndexOf(" ", offset);
      if (space > 0 && offset - space < 40) offset = space + 1;
    }
    return { ref: `r${i + 1}`, matterId: p.matterId, fileId: p.fileId, fileName: p.fileName, page: p.pageNo, quality: p.quality, text: p.text.slice(offset, offset + chars), offset };
  });
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Where `quote` is in `text`, with any run of whitespace in either matching any other: its start (inclusive) and
 * end (exclusive) in `text`. Every other character must be the same. Null when it isn't there.
 */
export function locateQuote(text: string, quote: string): { start: number; end: number } | null {
  const parts = quote.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  const m = new RegExp(parts.map(escapeRegExp).join("\\s+"), "u").exec(text);
  return m ? { start: m.index, end: m.index + m[0].length } : null;
}
