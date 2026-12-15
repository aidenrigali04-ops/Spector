/*
 * The paged view's layout (Task 16): where each page starts, from the document's blocks as the editor
 * measured them. Pure and deterministic: the same blocks and page always give the same pages, so typing
 * near a page's end and undoing it puts every page back where it was.
 *
 * The rules are Google Docs' print layout:
 * - A paragraph that doesn't fit splits between two lines, with at least two lines on each side (widow
 *   and orphan control). One of three lines or fewer never splits.
 * - A table splits between rows, its header rows drawn again at the top of each page it runs on to,
 *   and a page never ends on a header row.
 * - A heading keeps with the block after it: when that block can't start on the page, the heading goes
 *   to the next page with it. A run of headings goes together, unless it's more than a page.
 * - Any other block that doesn't fit starts the next page. One taller than a whole page (with no lines
 *   or rows to split at) runs across the boundary.
 * - A page break ends its page: the block after it starts the next one.
 *
 * Heights are pixels at 100%, measured as if there were no gaps between pages. Each page after the
 * first says how tall the gap before it is: from where the page before stopped to the next page's
 * text, the page's foot margin, the space between the sheets and the next page's head margin among
 * it. The editor draws that gap as a decoration (apps/web extensions/page-layout.ts).
 *
 * A page's text height, and the gap after it, can differ from page to page: a header or footer taller
 * than its margin takes room from every page that draws it, and page 1 can have its own (Different
 * first page). They're asked for by the page's index, from 0.
 */

/** A block as the editor measured it, in pixels at 100%. */
export interface PageBlock {
  /** From its top to its bottom, its margins left out. */
  height: number;
  /** The space between the block before's bottom and this block's top (their margins). Dropped at a page's top. */
  space?: number;
  /**
   * Each line's bottom, from the block's top, for a block that may split between lines (a paragraph).
   * A function is asked only when the block doesn't fit, so the editor measures lines only there.
   */
  lines?: readonly number[] | (() => readonly number[] | undefined);
  /** A heading: it goes to the next page with the block after it. */
  keepWithNext?: boolean;
  /** The block after a page break: it starts a page. */
  breakBefore?: boolean;
  /** A table's rows, top to bottom, and how many of the first are header rows, drawn on each page it runs on to. */
  rows?: { heights: readonly number[]; headerRows: number };
}

/**
 * Where a page starts: at a block's top, at one of its lines (`line` lines of it are on the page
 * before), or at one of a table's rows. `within` is a page that starts inside a block taller than a
 * page, which runs across the boundary with no gap of its own.
 */
export interface PageStart {
  block: number;
  line?: number;
  row?: number;
  within?: boolean;
}

export interface LaidOutPage {
  start: PageStart;
  /** How tall the gap before this page is: 0 for the first page and for one that starts `within` a block. */
  gap: number;
}

/** The blocks in order, or a function that measures the block at an index (undefined past the last). */
export type PageBlocks = readonly PageBlock[] | ((index: number) => PageBlock | undefined);

/** A measurement for every page, or one per page by its index (from 0). */
export type PerPage = number | ((page: number) => number);

export interface PaginateOptions {
  /**
   * From a page's text to the next page's text: the foot margin, the space between sheets, the head
   * margin. Per page, the gap after page `page`.
   */
  gap?: PerPage;
  /** Lay out from here, the start of a page of an earlier layout (never one `within` a block). The first page. */
  from?: PageStart;
  /** Which page `from` starts, by its index (0 when not given): what the per-page heights are asked for. */
  page?: number;
  /** Asked after each page is added (its index among the pages returned): true stops there. */
  until?: (page: LaidOutPage, index: number) => boolean;
}

/** Half a pixel is rounding in the measurements, not a line that doesn't fit. */
const SLACK = 0.5;
/** Lines kept together on each side of a split. */
const KEEP_LINES = 2;
/** A paragraph needs this many lines to split. */
const SPLIT_LINES = 4;

function linesOf(block: PageBlock): readonly number[] | undefined {
  const lines = typeof block.lines === "function" ? block.lines() : block.lines;
  return lines && lines.length > 0 ? lines : undefined;
}

/** A measurement in pixels: one the browser couldn't give (not a number, or infinite) counts as none. */
const px = (v: number | undefined) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0;

/**
 * A block as paginate reads it: every measurement a number of pixels, each line's bottom below the one
 * before and inside the block, and its lines asked for once. Whatever the editor measured, the layout
 * always ends.
 */
function cleaned(block: PageBlock): PageBlock {
  const height = px(block.height);
  const out: PageBlock = { ...block, height, space: px(block.space) };
  if (block.rows)
    out.rows = { heights: block.rows.heights.map(px), headerRows: px(block.rows.headerRows) };
  const source = block.lines;
  if (source) {
    let lines: readonly number[] | undefined | null = null;
    out.lines = () => {
      if (lines === null) {
        const raw = typeof source === "function" ? source() : source;
        let last = 0;
        lines = raw?.map((v) => (last = Math.min(height, Math.max(last, px(v)))));
      }
      return lines ?? undefined;
    };
  }
  return out;
}

/** The tops of a table's rows from its top, and its bottom: `tops[n]` is the last row's bottom. */
function rowTops(heights: readonly number[]): number[] {
  const tops = [0];
  for (const h of heights) tops.push(tops[tops.length - 1]! + Math.max(0, h));
  return tops;
}

/** How many leading rows a table repeats: its header rows, when at least one row follows them. */
function headerRowsOf(rows: NonNullable<PageBlock["rows"]>): number {
  const header = Math.max(0, Math.min(Math.floor(rows.headerRows), rows.heights.length));
  return header < rows.heights.length ? header : 0;
}

/** The least of a block that must start on a page for a heading to stay with it. */
function firstPart(block: PageBlock): number {
  if (block.rows && block.rows.heights.length > 0) {
    const tops = rowTops(block.rows.heights);
    return tops[Math.min(headerRowsOf(block.rows) + 1, block.rows.heights.length)]!;
  }
  if (block.lines) {
    const lines = linesOf(block);
    if (lines && lines.length >= SPLIT_LINES) return lines[KEEP_LINES - 1]!;
  }
  return block.height;
}

/**
 * Where each page starts, the first page first. `textHeight` is a page's text height, or each page's
 * by its index. The same arguments always give the same pages.
 */
export function paginate(
  blocks: PageBlocks,
  textHeight: PerPage,
  options: PaginateOptions = {},
): LaidOutPage[] {
  const source = typeof blocks === "function" ? blocks : (i: number) => blocks[i];
  const seen = new Map<number, PageBlock | undefined>();
  const at = (i: number): PageBlock | undefined => {
    if (!seen.has(i)) {
      const block = source(i);
      seen.set(i, block ? cleaned(block) : undefined);
    }
    return seen.get(i);
  };
  const whole = (v: number | undefined) => Math.floor(px(v));
  const perPage = (value: PerPage | undefined) =>
    typeof value === "function" ? (p: number) => px(value(p)) : () => px(value);
  const heightOf = perPage(textHeight);
  const gapAfter = perPage(options.gap);
  // The page being filled: its index, its text height, and from its text to the next page's text.
  let page = whole(options.page);
  let H = Math.max(1, heightOf(page));
  let pitch = H + gapAfter(page);
  const enter = (next: number) => {
    page = next;
    H = Math.max(1, heightOf(page));
    pitch = H + gapAfter(page);
  };
  const from: PageStart = { block: whole(options.from?.block) };
  if (options.from?.line !== undefined) from.line = whole(options.from.line);
  else if (options.from?.row !== undefined) from.row = whole(options.from.row);
  const pages: LaidOutPage[] = [{ start: from, gap: 0 }];
  let stopped = false;

  // The page being filled: how far down its text the next block goes, whether anything is on it yet,
  // and whether a block ran past its text (into the gap), so the next one starts a page.
  let y = 0;
  let empty = true;
  let full = false;

  const fits = (bottom: number) => bottom <= H + SLACK;

  const add = (page: LaidOutPage) => {
    pages.push(page);
    if (options.until?.(page, pages.length - 1)) stopped = true;
    return stopped;
  };

  /** A page starts here, the page before stopping `end` down its text; `top` is drawn above its text (a header row). */
  const turn = (start: PageStart, end: number, top = 0): boolean => {
    const gap = Math.max(0, pitch - end);
    y = Math.max(0, end - pitch) + top;
    empty = true;
    full = false;
    enter(page + 1);
    return add({ start, gap });
  };

  /** Content that ends `bottom` down the page, past its text: a page starts within it for each one it crosses. */
  const runAcross = (within: PageStart, bottom: number): boolean => {
    let end = bottom;
    empty = false;
    while (!fits(end)) {
      if (end <= pitch) {
        // It stops in the gap: whatever follows starts the next page.
        y = end;
        full = true;
        return false;
      }
      end -= pitch;
      enter(page + 1);
      if (add({ start: { ...within, within: true }, gap: 0 })) return true;
    }
    y = end;
    return false;
  };

  /** Whether heading `i`, `top` down the page, and the headings after it can stay here with the block they lead to. */
  const keepsHere = (i: number, top: number): boolean => {
    let need = at(i)!.height;
    for (let j = i + 1; ; j++) {
      const next = at(j);
      if (!next || next.breakBefore) return fits(top + need);
      const space = next.space ?? 0;
      if (next.keepWithNext) {
        need += space + next.height;
        if (need > H + SLACK) return true;
        continue;
      }
      if (fits(top + need + space + next.height)) return true;
      const least = need + space + firstPart(next);
      // More than a page together: they can't go as one, so they stay.
      return least > H + SLACK || fits(top + least);
    }
  };

  /** A paragraph from line `first`, its top `top` down the page. */
  const splitLines = (
    i: number,
    block: PageBlock,
    lines: readonly number[],
    first: number,
    top: number,
  ) => {
    const n = lines.length;
    // A page can't start past the last line.
    let s = Math.min(first, n);
    let yTop = top;
    for (;;) {
      const base = s > 0 ? lines[s - 1]! : 0;
      const rest = block.height - base;
      // What's left fits, or is no more lines (the block's foot only): the paragraph ends here.
      if (s >= n || fits(yTop + rest)) {
        y = yTop + rest;
        empty = false;
        return;
      }
      const left = n - s;
      let k = 0;
      while (k < left && fits(yTop + lines[s + k]! - base)) k++;
      if (!empty) {
        // Something above it on the page: two lines at least on each side, and none of three or fewer.
        if (s === 0 && n < SPLIT_LINES) k = 0;
        if (left - k < KEEP_LINES) k = left - KEEP_LINES;
        if (k < KEEP_LINES) k = 0;
      } else {
        // At the page's top: as many lines as fit (one at least), leaving two for the next page if it can.
        if (left - k < KEEP_LINES && left - KEEP_LINES >= 1) k = left - KEEP_LINES;
        k = Math.max(1, Math.min(k, left - 1));
        // One line left and it doesn't fit: a line taller than the page runs across it.
        if (k >= left) {
          runAcross({ block: i, line: s }, yTop + rest);
          return;
        }
      }
      if (k === 0) {
        if (turn({ block: i }, yTop)) return;
        yTop = y;
        continue;
      }
      if (turn({ block: i, line: s + k }, yTop + lines[s + k - 1]! - base)) return;
      s += k;
      yTop = y;
    }
  };

  /** A table from row `first`, its top (or the first row's, past a repeated header) `top` down the page. */
  const splitRows = (i: number, block: PageBlock, first: number, top: number) => {
    const rows = block.rows!;
    const n = rows.heights.length;
    const tops = rowTops(rows.heights);
    const header = headerRowsOf(rows);
    const headerHeight = tops[header]!;
    const below = Math.max(0, block.height - tops[n]!);
    // A page can't start past the last row.
    let r = Math.min(first, n);
    let yTop = top;
    for (;;) {
      if (r >= n || fits(yTop + tops[n]! - tops[r]! + below)) {
        y = yTop + tops[n]! - tops[r]! + below;
        empty = false;
        return;
      }
      let k = 0;
      while (r + k < n && fits(yTop + tops[r + k + 1]! - tops[r]!)) k++;
      // A page holds a row that isn't a header row, or the table starts on the next page.
      if (!empty && r === 0 && k <= header) {
        if (turn({ block: i }, yTop)) return;
        yTop = y;
        continue;
      }
      if (k === 0) {
        // A row taller than the page runs across it.
        if (runAcross({ block: i, row: r }, yTop + rows.heights[r]!)) return;
        r += 1;
        if (r >= n) {
          y += below;
          return;
        }
        if (!full) {
          yTop = y;
          continue;
        }
        if (turn({ block: i, row: r }, y, r >= header ? headerHeight : 0)) return;
        yTop = y;
        continue;
      }
      if (r + k >= n) {
        y = yTop + tops[n]! - tops[r]! + below;
        empty = false;
        return;
      }
      const end = yTop + tops[r + k]! - tops[r]!;
      if (turn({ block: i, row: r + k }, end, r + k >= header ? headerHeight : 0)) return;
      r += k;
      yTop = y;
    }
  };

  for (let i = from.block; !stopped; i++) {
    const block = at(i);
    if (!block) break;
    let top = y;
    const line = i === from.block ? from.line : undefined;
    const row = i === from.block ? from.row : undefined;
    if (line === undefined && row === undefined) {
      const space = empty ? 0 : (block.space ?? 0);
      top = y + space;
      const startsPage =
        !empty && (full || block.breakBefore || (block.keepWithNext && !keepsHere(i, top)));
      if (startsPage) {
        if (turn({ block: i }, top)) break;
        top = y;
      }
      if (fits(top + block.height)) {
        y = top + block.height;
        empty = false;
        continue;
      }
    } else if (row !== undefined && block.rows) {
      // A table continued on this page: its header rows are drawn first.
      const header = headerRowsOf(block.rows);
      if (header > 0 && row >= header) top = rowTops(block.rows.heights)[header]!;
    }

    // It doesn't fit.
    if (block.rows && block.rows.heights.length > 0) {
      splitRows(i, block, row ?? 0, top);
      continue;
    }
    const lines = block.lines ? linesOf(block) : undefined;
    if (lines && (lines.length >= SPLIT_LINES || line !== undefined)) {
      splitLines(i, block, lines, line ?? 0, top);
      continue;
    }
    if (!empty) {
      if (turn({ block: i }, top)) break;
      top = y;
      if (fits(top + block.height)) {
        y = top + block.height;
        empty = false;
        continue;
      }
    }
    if (runAcross({ block: i }, top + block.height)) break;
  }
  return pages;
}
