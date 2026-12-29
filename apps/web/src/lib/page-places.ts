import type { Span } from "./find-words";

/*
 * Marking words on a page's image. The route `/api/crm/records/[id]/places` says where each word of a page with a text
 * layer stands; here a stretch of the page's text becomes the boxes that cover it, one to a line.
 */

/** A word: where it starts and ends in the page's text, then its left, top, right and bottom on the image. */
type Word = readonly [start: number, end: number, left: number, top: number, right: number, bottom: number];

/**
 * What a page's original says about it. `words` is null when somebody has corrected the page's text since: the places
 * are in the text it had, and the wrong words would be marked. `printedPage`: the number printed on the page itself.
 */
export interface PagePlaces {
  words: Word[] | null;
  printedPage: string | null;
}

/** Sides are in parts of ten thousand of the image's width and height. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The boxes that cover a stretch of the page's text, one to a line. None when no word of it has a place. */
export function boxesOf(words: readonly Word[], { start, end }: Span): Box[] {
  const boxes: Box[] = [];
  for (const [from, to, left, top, right, bottom] of words) {
    if (to <= start || from >= end) continue;
    const last = boxes.at(-1);
    // On the same line, and further along it.
    if (last && left >= last.left && Math.min(last.bottom, bottom) - Math.max(last.top, top) > (bottom - top) / 2) {
      last.right = Math.max(last.right, right);
      last.top = Math.min(last.top, top);
      last.bottom = Math.max(last.bottom, bottom);
    } else {
      boxes.push({ left, top, right, bottom });
    }
  }
  return boxes;
}
