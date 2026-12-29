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
 * - A page break ends its page, however full it is: the block after it starts the next one.
 * - A footnote goes at the foot of the page its reference is on, in the references' order, and takes
 *   its room from the text: a line stays only if its notes fit too. A note of four lines or more may
 *   run on: two lines at least stay with its reference, nothing follows that line on the page, and the
 *   rest comes first at the foot of the next one, which may be all note.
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
  /** The footnotes whose references are in it, in order. */
  notes?: readonly PageNote[];
}

/** A footnote as the editor measured it, in pixels at 100%. */
export interface PageNote {
  /**
   * How far down its block the middle of its reference is: the line or row that's on has it. Asked only
   * when the block doesn't fit whole.
   */
  at: number | (() => number);
  /** Each of its lines' bottoms, from its top, as it's drawn at a page's foot. */
  lines: readonly number[];
}

/** The lines of a note that are on a page: `from` up to `to`. The note is the block's own object. */
export interface NotePart {
  note: PageNote;
  from: number;
  to: number;
}

/** A note still to finish where a page starts: its lines from `from` on go at that page's foot first. */
export type CarriedNote = Pick<NotePart, "note" | "from">;

/** Above a page's first note: the rule that divides the notes from the text, and the space about it. */
export const NOTES_HEAD = 17;
/** Between one note and the next. */
export const NOTE_SPACE = 4;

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
  /**
   * The notes left over from the page before, part of where this page starts. They come first at its foot.
   * When they leave no room for any text, the next page starts at the same place in it, a whole page down.
   */
  carried?: readonly CarriedNote[];
  /** The notes at its foot, in order. Whole once the next page has been added. */
  notes?: readonly NotePart[];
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
  /** The notes that page carried over (`carried` of the earlier layout's page). */
  carried?: readonly CarriedNote[];
  /** Asked after each page is added (its index among the pages returned): true stops there. */
  until?: (page: LaidOutPage, index: number) => boolean;
}

/** Half a pixel is rounding in the measurements, not a line that doesn't fit. */
const SLACK = 0.5;
/** Lines kept together on each side of a split. */
const KEEP_LINES = 2;
/** A paragraph, or a note, needs this many lines to split. */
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
  delete out.notes;
  return out;
}

/** A note as paginate reads it: at least one line, each one's bottom below the one before, its place asked for once. */
interface CleanNote {
  note: PageNote;
  lines: readonly number[];
  at: () => number;
}

function cleanedNote(note: PageNote): CleanNote {
  let last = 0;
  const lines = note.lines.map((v) => (last = Math.max(last, px(v))));
  let at: number | null = null;
  return {
    note,
    lines: lines.length ? lines : [0],
    at: () => (at ??= px(typeof note.at === "function" ? note.at() : note.at)),
  };
}

/** The fewest of a note's lines that stay with its reference: two, or all of three or fewer. */
const leastLines = (note: CleanNote) =>
  note.lines.length < SPLIT_LINES ? note.lines.length : KEEP_LINES;

/** Which line (or row) of a block each of its notes is on, from their bottoms: in order, the last at most. */
function linesWithNotes(notes: readonly CleanNote[], bottoms: readonly number[]): number[] {
  let line = 0;
  return notes.map((note) => {
    while (line < bottoms.length - 1 && bottoms[line]! < note.at()) line++;
    return line;
  });
}

/**
 * How much more of a page's foot these notes need, `foot` taken already: all of each but the last, and the
 * last's fewest lines (or all of it: `whole`).
 */
function needed(notes: readonly CleanNote[], foot: number, whole = false): number {
  let need = 0;
  notes.forEach((note, i) => {
    const lines = i === notes.length - 1 && !whole ? leastLines(note) : note.lines.length;
    need += (foot + need > 0 ? NOTE_SPACE : NOTES_HEAD) + note.lines[lines - 1]!;
  });
  return need;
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

/** The least of a block that must start on a page for a heading to stay with it, and the notes on that much of it. */
function firstPart(
  block: PageBlock,
  notes: readonly CleanNote[],
): { height: number; notes: readonly CleanNote[] } {
  if (block.rows && block.rows.heights.length > 0) {
    const tops = rowTops(block.rows.heights);
    const rows = Math.min(headerRowsOf(block.rows) + 1, block.rows.heights.length);
    const on = linesWithNotes(notes, tops.slice(1));
    return { height: tops[rows]!, notes: notes.filter((_, n) => on[n]! < rows) };
  }
  if (block.lines) {
    const lines = linesOf(block);
    if (lines && lines.length >= SPLIT_LINES) {
      const on = linesWithNotes(notes, lines);
      return { height: lines[KEEP_LINES - 1]!, notes: notes.filter((_, n) => on[n]! < KEEP_LINES) };
    }
  }
  return { height: block.height, notes };
}

const NO_NOTES: readonly CleanNote[] = [];

/**
 * Where each page starts, the first page first, and the footnotes at its foot. `textHeight` is a page's
 * text height, or each page's by its index. The same arguments always give the same pages.
 */
export function paginate(
  blocks: PageBlocks,
  textHeight: PerPage,
  options: PaginateOptions = {},
): LaidOutPage[] {
  const source = typeof blocks === "function" ? blocks : (i: number) => blocks[i];
  const seen = new Map<number, PageBlock | undefined>();
  const noted = new Map<number, readonly CleanNote[]>();
  const at = (i: number): PageBlock | undefined => {
    if (!seen.has(i)) {
      const block = source(i);
      seen.set(i, block ? cleaned(block) : undefined);
      if (block?.notes?.length) noted.set(i, block.notes.map(cleanedNote));
    }
    return seen.get(i);
  };
  /** The notes of the block at `i`, once it's been read. */
  const notesAt = (i: number) => noted.get(i) ?? NO_NOTES;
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
  const pages: LaidOutPage[] = [];
  let stopped = false;

  // The page being filled: how far down its text the next block goes, whether any text is on it yet,
  // and whether nothing more goes on it: a block ran past its text (into the gap), or a note ran on.
  let y = 0;
  let empty = true;
  let full = false;
  // How much of its foot the notes take, the notes to finish on the next page, and where its text starts,
  // the header rows drawn again above it left out and by themselves.
  let foot = 0;
  let waiting: { note: CleanNote; from: number }[] = [];
  let textTop = 0;
  let headerTop = 0;

  /** Whether the text may end `bottom` down the page, with these notes more at its foot. */
  const fits = (bottom: number, notes: readonly CleanNote[] = NO_NOTES, whole = false) =>
    bottom + foot + (notes.length ? needed(notes, foot, whole) : 0) <= H + SLACK;
  /** Nothing is on the page: what doesn't fit on it fits on none. */
  const fresh = () => empty && foot === 0;

  /**
   * Puts a note at the page's foot from its line `first`, under text that ends `bottom` down it: as many
   * lines as fit, the rest on the next page. At the top of a page (`carried`) one line at least.
   */
  const putNote = (note: CleanNote, first: number, bottom: number, carried = false) => {
    if (waiting.length) {
      waiting.push({ note, from: first });
      return;
    }
    const { lines } = note;
    const base = first > 0 ? lines[first - 1]! : 0;
    const space = foot > 0 ? NOTE_SPACE : NOTES_HEAD;
    const room = H + SLACK - bottom - foot - space;
    const left = lines.length - first;
    let k = 0;
    while (k < left && lines[first + k]! - base <= room) k++;
    if (k < left) {
      if (left - k < KEEP_LINES && left > KEEP_LINES) k = left - KEEP_LINES;
      if (carried) k = Math.max(1, k);
      else if (k < leastLines(note)) k = 0;
    }
    if (k > 0) {
      foot += space + lines[first + k - 1]! - base;
      const now = pages[pages.length - 1]!;
      now.notes = [...(now.notes ?? []), { note: note.note, from: first, to: first + k }];
    }
    if (k < left) {
      waiting.push({ note, from: first + k });
      full = true;
    }
  };
  const putNotes = (notes: readonly CleanNote[], bottom: number) => {
    for (const note of notes) putNote(note, 0, bottom);
  };

  const add = (page: LaidOutPage) => {
    pages.push(page);
    if (pages.length > 1 && options.until?.(page, pages.length - 1)) stopped = true;
    return stopped;
  };

  /** A page starts here, and what was left of the notes goes at its foot: a page of notes alone if it takes that. */
  const open = (start: PageStart, gap: number, top: number): boolean => {
    for (;;) {
      y = textTop + top;
      headerTop = top;
      empty = true;
      full = false;
      foot = 0;
      const carried = waiting;
      waiting = [];
      const next: LaidOutPage = { start, gap };
      if (carried.length) next.carried = carried.map((c) => ({ note: c.note.note, from: c.from }));
      if (add(next)) return true;
      carried.forEach((c, i) => putNote(c.note, c.from, textTop, i === 0));
      if (!full) return false;
      gap = Math.max(0, pitch - textTop);
      textTop = 0;
      enter(page + 1);
    }
  };

  /** A page starts here, the page before stopping `end` down its text; `top` is drawn above its text (a header row). */
  const turn = (start: PageStart, end: number, top = 0): boolean => {
    const gap = Math.max(0, pitch - end);
    textTop = Math.max(0, end - pitch);
    enter(page + 1);
    return open(start, gap, top);
  };

  /** The notes carried to this page leave no room for the text it starts with: that starts the next one. */
  const skip = (): boolean => turn(pages[pages.length - 1]!.start, textTop, headerTop);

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
      foot = 0;
      enter(page + 1);
      if (add({ start: { ...within, within: true }, gap: 0 })) return true;
    }
    y = end;
    return false;
  };

  /** Whether heading `i`, `top` down the page, and the headings after it can stay here with the block they lead to. */
  const keepsHere = (i: number, top: number): boolean => {
    let need = at(i)!.height;
    let notes = notesAt(i);
    /** Whether that much is more than a page. */
    const tooMuch = (height: number, own: readonly CleanNote[]) =>
      height + needed(own, 0) > H + SLACK;
    for (let j = i + 1; ; j++) {
      const next = at(j);
      if (!next || next.breakBefore) return fits(top + need, notes);
      const space = next.space ?? 0;
      const own = notesAt(j);
      if (next.keepWithNext) {
        need += space + next.height;
        if (own.length) notes = [...notes, ...own];
        if (tooMuch(need, notes)) return true;
        continue;
      }
      if (fits(top + need + space + next.height, own.length ? [...notes, ...own] : notes))
        return true;
      const first = firstPart(next, own);
      const least = need + space + first.height;
      const leastNotes = first.notes.length ? [...notes, ...first.notes] : notes;
      // More than a page together: they can't go as one, so they stay.
      return tooMuch(least, leastNotes) || fits(top + least, leastNotes);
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
    const notes = notesAt(i);
    const on = notes.length ? linesWithNotes(notes, lines) : [];
    /** The notes on lines `a` up to `b`. */
    const notesOn = (a: number, b: number) =>
      notes.length ? notes.filter((_, k) => on[k]! >= a && on[k]! < b) : NO_NOTES;
    // A page can't start past the last line.
    let s = Math.min(first, n);
    let yTop = top;
    for (;;) {
      const base = s > 0 ? lines[s - 1]! : 0;
      const left = n - s;
      /** Where the first `k` of the lines left end: all of them, with the block's foot. */
      const bottom = (k: number) => yTop + (k === left ? block.height : lines[s + k - 1]!) - base;
      const alone = fresh();
      let k = 0;
      /** Puts lines on the page, as far as each place the paragraph may split, while they fit with their notes. */
      const fill = (splits: (k: number) => boolean) => {
        for (let next = k + 1; next <= left && !full; next++) {
          if (next < left && !splits(next)) continue;
          const own = notesOn(s + k, s + next);
          if (!fits(bottom(next), own)) return;
          putNotes(own, bottom(next));
          k = next;
        }
      };
      if (left > 0) {
        // Two lines at least on each side, and none of three or fewer.
        fill((k) => k >= KEEP_LINES && left - k >= KEEP_LINES);
        if (k === 0 && alone) {
          // At the page's top: one line, leaving two for the next page if it can.
          fill((k) => left - k >= KEEP_LINES || left === KEEP_LINES);
          // Not even that: a line as tall as the page, or with its notes taller.
          if (k === 0) {
            k = 1;
            if (left === 1 && !fits(bottom(1))) {
              // The last line runs across the pages.
              if (!runAcross({ block: i, line: s }, bottom(1))) putNotes(notesOn(s, n), y);
              return;
            }
            putNotes(notesOn(s, s + 1), bottom(1));
          }
        }
      }
      // All of it is on: the paragraph ends here.
      if (k === left) {
        y = yTop + block.height - base;
        empty = false;
        return;
      }
      if (k === 0) {
        if (empty ? skip() : turn({ block: i }, yTop)) return;
      } else {
        if (turn({ block: i, line: s + k }, bottom(k))) return;
        s += k;
      }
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
    const notes = notesAt(i);
    const on = notes.length ? linesWithNotes(notes, tops.slice(1)) : [];
    /** The notes in rows `a` up to `b`. */
    const notesOn = (a: number, b: number) =>
      notes.length ? notes.filter((_, k) => on[k]! >= a && on[k]! < b) : NO_NOTES;
    const turnAt = (row: number, end: number) =>
      turn(
        row > 0 ? { block: i, row } : { block: i },
        end,
        row >= header && row > 0 ? headerHeight : 0,
      );
    // A page can't start past the last row.
    let r = Math.min(first, n);
    let yTop = top;
    for (;;) {
      const alone = fresh();
      const bottom = (k: number) => yTop + tops[r + k]! - tops[r]!;
      let k = 0;
      // A page holds a row that isn't a header row, or the table starts on the next page.
      let step = r === 0 && !alone ? header + 1 : 1;
      while (r + k < n && !full) {
        const next = k + step;
        const own = notesOn(r + k, r + next);
        if (!fits(bottom(next), own)) break;
        putNotes(own, bottom(next));
        k = next;
        step = 1;
      }
      if (k === 0 && r < n) {
        const own = notesOn(r, r + 1);
        if (!alone && (r === 0 || foot > 0 || own.length > 0)) {
          if (empty ? skip() : turnAt(r, yTop)) return;
          yTop = y;
          continue;
        }
        if (fits(bottom(1))) {
          // The row fits, not its notes with it: they run on.
          putNotes(own, bottom(1));
          k = 1;
        } else {
          // A row taller than the page runs across it.
          if (runAcross({ block: i, row: r }, bottom(1))) return;
          putNotes(own, y);
          r += 1;
          if (r >= n) {
            y += below;
            return;
          }
          if (full && turnAt(r, y)) return;
          yTop = y;
          continue;
        }
      }
      if (r + k >= n) {
        y = yTop + tops[n]! - tops[r]! + below;
        empty = false;
        return;
      }
      if (turnAt(r + k, bottom(k))) return;
      r += k;
      yTop = y;
    }
  };

  // The first page: a table continued on it has its header rows drawn first.
  waiting = (options.carried ?? []).map((c) => {
    const note = cleanedNote(c.note);
    return { note, from: Math.min(whole(c.from), note.lines.length - 1) };
  });
  const continued = from.row === undefined ? undefined : at(from.block)?.rows;
  const drawn = continued ? headerRowsOf(continued) : 0;
  open(from, 0, drawn > 0 && from.row! >= drawn ? rowTops(continued!.heights)[drawn]! : 0);

  let last = from.block;
  for (let i = from.block; !stopped; i++) {
    const block = at(i);
    last = i;
    if (!block) break;
    const notes = notesAt(i);
    let top = y;
    const line = i === from.block ? from.line : undefined;
    const row = i === from.block ? from.row : undefined;
    if (line === undefined && row === undefined) {
      // A page break ends the page it's on: on the next one it would leave a page with nothing on it.
      if (
        !empty &&
        !block.breakBefore &&
        block.height === 0 &&
        !notes.length &&
        at(i + 1)?.breakBefore
      ) {
        y += block.space ?? 0;
        continue;
      }
      // A page break stays on the page a note closed: it has ended already.
      if (waiting.length && !empty && !block.breakBefore && block.height === 0 && !notes.length)
        continue;
      top = y + (empty ? 0 : (block.space ?? 0));
      const startsPage =
        !empty && (full || block.breakBefore || (block.keepWithNext && !keepsHere(i, top)));
      if (startsPage) {
        if (turn({ block: i }, top)) break;
        top = y;
      }
      // Nor does a heading stay alone above the notes carried to its page.
      if (empty && foot > 0 && block.keepWithNext && !keepsHere(i, top)) {
        if (skip()) break;
        top = y;
      }
      if (fits(top + block.height, notes, true)) {
        y = top + block.height;
        empty = false;
        putNotes(notes, y);
        continue;
      }
    }

    // It doesn't fit, or a note of it runs on: what comes after that note's line goes to the next page.
    if (block.rows && block.rows.heights.length > 0) {
      splitRows(i, block, row ?? 0, top);
      continue;
    }
    const lines = block.lines ? linesOf(block) : undefined;
    if (lines && (lines.length >= SPLIT_LINES || line !== undefined)) {
      splitLines(i, block, lines, line ?? 0, top);
      continue;
    }
    if (!empty && !fits(top + block.height, notes)) {
      if (turn({ block: i }, top)) break;
      top = y;
    }
    if (empty && foot > 0 && !fits(top + block.height, notes)) {
      if (skip()) break;
      top = y;
    }
    if (fits(top + block.height)) {
      // Its notes may not fit with it: they run on.
      y = top + block.height;
      empty = false;
    } else if (runAcross({ block: i }, top + block.height)) break;
    putNotes(notes, y);
  }
  // What's left of the last notes, on pages after the text.
  if (!stopped && waiting.length) turn({ block: last }, y);
  return pages;
}
