/*
 * The table of contents (Task 17): a block that holds no text of its own. It's drawn from the document's
 * Heading 1 to 3, each with its number when headings are numbered, and follows them as they change, with no
 * refresh to press. "With page numbers" shows each heading's page from the paged layout, after a dotted
 * leader; "With blue links" shows the headings as links. Either way an entry jumps to its heading.
 *
 * Only its style is stored: the entries are the headings', worked out where it's drawn, so a document's text
 * and search never hold them twice.
 */

/** The node's name in a document's content. */
export const TABLE_OF_CONTENTS = "tableOfContents";

/** How its entries are drawn. */
export const CONTENTS_STYLES = ["page_numbers", "links"] as const;
export type ContentsStyle = (typeof CONTENTS_STYLES)[number];

/** A stored style as one this build draws: any other is the default, page numbers. */
export const contentsStyleOf = (value: unknown): ContentsStyle =>
  value === "links" ? "links" : "page_numbers";

/**
 * The page each position is on, from where each page starts (positions in order, the first page's first):
 * the last page that starts at or before it, from 1. Pages that start at one place (a page all footnote
 * before the one its text goes on to) give the last of them.
 */
export function pageAt(starts: readonly number[], pos: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  if (hi < 0 || pos < starts[0]!) return 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid]! <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}
