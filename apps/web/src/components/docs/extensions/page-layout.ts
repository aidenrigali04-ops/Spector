import {
  paginate,
  TABLE_OF_CONTENTS,
  type CarriedNote,
  type LaidOutPage,
  type PageBlock,
  type PageNote,
  type PageStart,
} from "@spector/core/docs";
import { Extension, type Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { TableMap } from "@tiptap/pm/tables";
import { DocAttrStep, ReplaceStep, type Mapping, type Step } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { deskTop } from "../desk";
import { HEADER_FOOTER_SETTINGS } from "./document";
import { footnoteAt, footnotesOf, FROM_NOTE, markSteps, type NoteAt } from "./footnote";
import { lineBottoms, linesOf, type Line } from "./lines";
import { forgetNoteLines, noteMeasurer } from "./note-lines";
import { PAGE_BREAK_INSERTED } from "./page-break";

/*
 * Real pages on the paged view (Task 16), as Google Docs' print layout draws them: each page its own
 * sheet, with the desk between. `paginate` (in @spector/core/docs) decides where each page starts from
 * the blocks as this plugin measures them; the gap between two pages (the page's foot margin, the desk
 * between the sheets, the next page's head margin) is a widget decoration, never a node, so it never
 * saves, undoes or goes stale with the text:
 * - between blocks: a block before the block that starts the page (before its list item, for an
 *   item's first paragraph, so the item's number stays on its first line);
 * - in a paragraph: a block at the first character of the line that starts the page, which sits at a
 *   soft wrap, so the lines on either side wrap as before;
 * - in a table: a row before the row that starts the page, then copies of the table's header rows
 *   (hidden from screen readers, never edited).
 * The sheets are drawn behind the text from the page count (doc-page.tsx), so the gaps show the desk.
 * Every block's top margin is 0 (headings keep their space before as padding, doc-body.tsx), so a gap
 * adds exactly its own height and measuring takes it straight back out.
 *
 * Layout runs after the frame, never inside a transaction: a change marks where it starts, and in the
 * browser's idle time the plugin measures from the page before it, subtracting the gaps already drawn,
 * and stops once two pages in a row start where they did, after as tall a gap. A turn takes a few
 * milliseconds; when a change moves the pages after it, those past the first turn's wait until the
 * typing pauses, and the next change's own pages never wait. Typing that changes no block's height
 * (most keys) is seen to move no page without measuring anything. On opening, pages 1 to 3 are laid
 * out first and the rest in idle time. Pageless, or a desk too narrow for a whole page, has no pages:
 * the plugin draws nothing. Heights are pixels at 100%; the zoom scales the sheet.
 *
 * Footnotes go at the foot of their reference's page and take their room from its text. Each page of the
 * layout says which lines of which notes are on it, and footnotes.tsx draws them there; here they're only
 * measured (note-lines.ts) and laid out, so a note that grows by a line may move the text after it. A page
 * that's all note has no text: the next one starts at the same place, and their gaps are drawn as one.
 *
 * Headers and footers (header-footer.tsx) are drawn on the sheets, not here. One taller than its
 * margin changes the pages' text height (page 1's alone, with Different first page): the geometry,
 * which lays everything out again. Typing in one changes a setting of the document's, never its text,
 * so it lays nothing out.
 */

declare module "@tiptap/core" {
  interface EditorEvents {
    /**
     * The pages are all laid out, the last of the work having moved none of them: there's no
     * transaction then to say so (PageLayoutView.turn).
     */
    pagesDone: void;
  }
}

/** The page the editor lays out on, in pixels at 100%: null on Pageless or a narrow desk. */
export interface PageGeometry {
  /** A page's text height, after page 1. */
  textHeight: number;
  /** From one page's text to the next page's, after page 1: foot margin, the desk between, head margin. */
  gap: number;
  /** Page 1's text height, and from its text to page 2's: its header and footer can be its own. */
  first?: { textHeight: number; gap: number };
  /** The text's width: a change moves every line. */
  textWidth: number;
  /** The zoom the sheet is drawn at: measurements are divided by it. */
  scale: number;
}

/** `end`: a page after the text ends, for what's left of the last notes. */
type PageKind = "block" | "line" | "row" | "within" | "end";

/** The lines of a footnote on a page: `from` up to `to`, of the note whose reference is at `pos`. */
export interface NoteMark {
  pos: number;
  from: number;
  to: number;
}

/** A page of the layout: where its text starts in the document, and the gap drawn before it. */
export interface PageMark {
  /** A block's position, a line's first character's, or a table row's. */
  pos: number;
  kind: PageKind;
  gap: number;
  /** A page that starts at a line: how many lines of its paragraph are on the pages before. */
  line?: number;
  /** A page that starts at a table row: the header rows drawn again above it (their ids), if any. */
  header?: string;
  /** Notes the page before didn't finish, from the line each goes on at: they're first at this page's foot. */
  carried?: readonly Pick<NoteMark, "pos" | "from">[];
  /** The notes at its foot. Not part of where it starts: the page is laid out before they're known. */
  notes?: readonly NoteMark[];
}

/** A part of the document whose pages must be laid out again. */
interface Range {
  from: number;
  to: number;
  /** Only text changed there, each change inside one text block: no block was made or taken away. */
  inline: boolean;
}

/**
 * Where the layout must be done again: from the page before `from`, until two pages start where they did
 * past `to`. `then` is the work after it, further on (the pages past a turn that ran out of time): a
 * change's own pages are laid out first, and a turn that gets there does both.
 */
interface Todo extends Range {
  then: Todo | null;
}

export interface PageLayoutState {
  geometry: PageGeometry | null;
  pages: readonly PageMark[];
  decorations: DecorationSet;
  todo: Todo | null;
  /** A change scrolled the caret into view since the last layout: the layout does too. */
  follow: boolean;
}

type PageLayoutMeta =
  | { geometry: PageGeometry | null }
  | { relayout: true }
  | { redo: { from: number; to: number } }
  | { laidOut: LaidOut };

export const pageLayoutKey = new PluginKey<PageLayoutState>("spector:docs:page-layout");

const NONE: PageLayoutState = {
  geometry: null,
  pages: [],
  decorations: DecorationSet.empty,
  todo: null,
  follow: false,
};

/** On opening, the first layout stops after this many pages, drawn at once; the rest follow in idle time. */
const FIRST_PAGES = 3;
/** A change of text in this many blocks or fewer is first checked for a change of height. */
const QUICK_BLOCKS = 8;
/** Space kept between the caret and the desk's edge when the caret is brought back into view (ProseMirror's own). */
const FOLLOW_MARGIN = 5;
/** The most one turn of layout takes, in milliseconds, so typing never waits long behind it. */
const TURN_MS = 8;
/**
 * After a change, the pages around it are laid out at once and the rest once the typing has paused this
 * long: each turn redraws gaps, and the browser lays the whole text out again in the frame after it.
 */
const QUIET_MS = 500;

/** The pages, and whether the layout is done (none to do). */
export function pageLayoutOf(state: EditorState): { pages: number; done: boolean } {
  const layout = pageLayoutKey.getState(state);
  if (!layout?.geometry) return { pages: 0, done: true };
  return { pages: Math.max(1, layout.pages.length), done: !pending(layout) };
}

/**
 * Work the layout looked at and found nothing to change in. It isn't dispatched (a transaction runs
 * every listener the editor has, the toolbar's among them), so it's noted here and dropped at the next
 * change.
 */
const settled = new WeakSet<Todo>();

/** The work to do now: the first of the layout's not yet found to change nothing. */
function current(layout: PageLayoutState): Todo | null {
  let todo = layout.todo;
  while (todo && settled.has(todo)) todo = todo.then;
  return todo;
}

const pending = (layout: PageLayoutState) => current(layout) !== null;

/** Lays the text out on these pages, or on none (Pageless, or a desk too narrow for a whole page). */
/** Lays the pages over `from` to `to` out again: a block there was drawn taller or shorter, the document as it was. */
export function layOutAgain(view: EditorView, from: number, to: number): void {
  if (view.isDestroyed || !pageLayoutKey.getState(view.state)?.geometry) return;
  view.dispatch(
    view.state.tr.setMeta(pageLayoutKey, { redo: { from, to } }).setMeta("addToHistory", false),
  );
}

export function setPageGeometry(editor: Editor, geometry: PageGeometry | null): void {
  if (editor.isDestroyed) return;
  const now = pageLayoutKey.getState(editor.state)?.geometry ?? null;
  if (sameGeometry(now, geometry) && now?.scale === geometry?.scale) return;
  editor.view.dispatch(editor.state.tr.setMeta(pageLayoutKey, { geometry }));
}

function sameGeometry(a: PageGeometry | null, b: PageGeometry | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.textHeight === b.textHeight &&
    a.gap === b.gap &&
    a.textWidth === b.textWidth &&
    (a.first?.textHeight ?? a.textHeight) === (b.first?.textHeight ?? b.textHeight) &&
    (a.first?.gap ?? a.gap) === (b.first?.gap ?? b.gap)
  );
}

/* ───────────────────────────── changes ───────────────────────────── */

/** Whether a step changed only text, inside one text block, or marks: no block made, joined or taken away. */
function inlineStep(step: Step, doc: ProseMirrorNode): boolean {
  if (markSteps(step).length > 0) return true;
  if (!(step instanceof ReplaceStep) || step.slice.openStart > 0 || step.slice.openEnd > 0)
    return false;
  let inline = true;
  step.slice.content.forEach((node) => {
    if (!node.isInline) inline = false;
  });
  if (!inline) return false;
  const $from = doc.resolve(step.from);
  // Inside a footnote too: its own text, in the block its reference is in.
  return $from.parent.inlineContent && $from.sameParent(doc.resolve(step.to));
}

/** The part of the document a transaction changed, in its new positions: null if none. */
export function touchedRange(tr: Transaction): Range | null {
  if (!tr.docChanged) return null;
  let from = Infinity;
  let to = -Infinity;
  let inline = true;
  tr.steps.forEach((step, i) => {
    // A header or footer: drawn on the sheets, nothing in the text moves.
    if (step instanceof DocAttrStep && HEADER_FOOTER_SETTINGS.has(step.attr)) return;
    const after = tr.mapping.slice(i);
    const size = tr.docs[i]!.content.size;
    inline &&= inlineStep(step, tr.docs[i]!);
    // Attribute and mark steps move no positions, but they change how the text is drawn.
    const marks = markSteps(step);
    const {
      from: a,
      to: b,
      pos,
    }: { from?: number; to?: number; pos?: number } = marks.length
      ? { from: Math.min(...marks.map((m) => m.from)), to: Math.max(...marks.map((m) => m.to)) }
      : (step as object);
    const start = step instanceof DocAttrStep ? 0 : (a ?? pos ?? 0);
    const end = step instanceof DocAttrStep ? size : (b ?? (pos !== undefined ? pos + 1 : size));
    from = Math.min(from, after.map(start, -1));
    to = Math.max(to, after.map(Math.min(end, size), 1));
  });
  return Number.isFinite(from) ? { from, to: Math.max(from, to), inline } : null;
}

function mapPages(pages: readonly PageMark[], mapping: Mapping): PageMark[] {
  // A note stays its reference's, whatever is typed before it.
  const moved = <T extends { pos: number }>(notes: readonly T[]) =>
    notes.map((n) => ({ ...n, pos: mapping.map(n.pos, 1) }));
  return pages.map((p) => {
    const page = { ...p, pos: mapping.map(p.pos, -1) };
    if (p.notes) page.notes = moved(p.notes);
    if (p.carried) page.carried = moved(p.carried);
    return page;
  });
}

function mapTodo(todo: Todo | null, mapping: Mapping): Todo | null {
  if (!todo) return null;
  const from = mapping.map(todo.from, -1);
  return {
    from,
    to: Math.max(from, mapping.map(todo.to, 1)),
    inline: todo.inline,
    then: mapTodo(todo.then, mapping),
  };
}

function rangesOf(todo: Todo | null): Range[] {
  const ranges: Range[] = [];
  for (let t = todo; t; t = t.then) ranges.push({ from: t.from, to: t.to, inline: t.inline });
  return ranges;
}

/** Ranges as work in the document's order, the ones that overlap made one. */
function chain(ranges: readonly Range[]): Todo | null {
  const merged: Range[] = [];
  for (const range of [...ranges].sort((a, b) => a.from - b.from)) {
    const last = merged[merged.length - 1];
    if (last && range.from <= last.to) {
      last.to = Math.max(last.to, range.to);
      last.inline &&= range.inline;
    } else merged.push({ ...range });
  }
  let todo: Todo | null = null;
  for (let i = merged.length - 1; i >= 0; i--) todo = { ...merged[i]!, then: todo };
  return todo;
}

function apply(tr: Transaction, value: PageLayoutState, newState: EditorState): PageLayoutState {
  let next = value;
  if (tr.docChanged && value.geometry) {
    const touched = touchedRange(tr);
    // The change's pages first, then the work left from before (never widened to reach it).
    const left = mapTodo(current(value), tr.mapping);
    next = {
      geometry: value.geometry,
      pages: mapPages(value.pages, tr.mapping),
      decorations: value.decorations.map(tr.mapping, tr.doc),
      todo: touched ? chain([touched, ...rangesOf(left)]) : left,
      // Not to the text's caret while a note is typed in: the note grows at the foot of its page.
      follow:
        !tr.getMeta(FROM_NOTE) &&
        (value.follow || tr.scrolledIntoView || Boolean(tr.getMeta(PAGE_BREAK_INSERTED))),
    };
  }
  const meta = tr.getMeta(pageLayoutKey) as PageLayoutMeta | undefined;
  if (!meta) return next;
  const everything: Todo = { from: 0, to: newState.doc.content.size, inline: false, then: null };
  if ("geometry" in meta) {
    const geometry = meta.geometry;
    if (!geometry) return NONE;
    // Another page or zoom: laid out again, the gaps drawn now kept until the new ones replace them.
    // It's no change at the caret, so the desk stays where it is: a header may be growing on a page
    // far from the text last typed.
    return { ...next, geometry, todo: everything, follow: false };
  }
  if ("relayout" in meta) return next.geometry ? { ...next, todo: everything } : next;
  // A block drawn taller or shorter with no change of its own (a table of contents, when a heading changed).
  if ("redo" in meta)
    return next.geometry
      ? { ...next, todo: chain([{ ...meta.redo, inline: false }, ...rangesOf(current(next))]) }
      : next;
  return { ...next, ...meta.laidOut, follow: false };
}

/* ───────────────────────────── the blocks ───────────────────────────── */

const LIST_ITEMS = new Set(["listItem", "taskItem"]);

/** A block paginate places: a text block, a table, or a leaf block (a rule, a page break). */
interface Entry {
  pos: number;
  node: ProseMirrorNode;
  /** A list item's first paragraph: its gap goes before the item. */
  firstInItem: boolean;
  /** The block after a page break. */
  breakBefore: boolean;
}

const isTable = (node: ProseMirrorNode) => node.type.spec.tableRole === "table";
/** A table of contents: it splits between its entries, as a paragraph does between lines. */
const isContents = (node: ProseMirrorNode) => node.type.name === TABLE_OF_CONTENTS;
const isContentsAt = (doc: ProseMirrorNode, pos: number) => {
  const node = doc.nodeAt(pos);
  return node !== null && isContents(node);
};

/** The document's blocks in order, from the one at `from`. */
function* blocksFrom(doc: ProseMirrorNode, from: number): Generator<Entry> {
  let afterBreak = false;
  function* walk(node: ProseMirrorNode, start: number): Generator<Entry> {
    let pos = start;
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      const end = pos + child.nodeSize;
      if (end > from) {
        if (child.isTextblock || isTable(child) || child.isLeaf) {
          if (pos >= from && child.isBlock) {
            const firstInItem = i === 0 && LIST_ITEMS.has(node.type.name);
            yield { pos, node: child, firstInItem, breakBefore: afterBreak };
            afterBreak = child.type.name === "pageBreak";
          }
        } else if (child.isBlock) {
          yield* walk(child, pos + 1);
        }
      }
      pos = end;
    }
  }
  yield* walk(doc, 0);
}

/** The blocks paginate places that a range touches, `most` + 1 at the most. */
function blocksTouching(doc: ProseMirrorNode, from: number, to: number, most: number): Entry[] {
  const found: Entry[] = [];
  const walk = (node: ProseMirrorNode, start: number) => {
    let pos = start;
    for (let i = 0; i < node.childCount && pos <= to && found.length <= most; i++) {
      const child = node.child(i);
      const end = pos + child.nodeSize;
      if (end >= from) {
        if (child.isTextblock || isTable(child) || child.isLeaf) {
          if (child.isBlock)
            found.push({ pos, node: child, firstInItem: false, breakBefore: false });
        } else if (child.isBlock) walk(child, pos + 1);
      }
      pos = end;
    }
  };
  walk(doc, 0);
  return found;
}

/** Where a block's gap goes: before it, or before its list item. */
const anchorOf = (entry: Pick<Entry, "pos" | "firstInItem">) =>
  entry.firstInItem ? entry.pos - 1 : entry.pos;

/** Where a block at `pos` puts its gap, read from the document. */
function anchorAt(doc: ProseMirrorNode, pos: number): number {
  const $pos = doc.resolve(pos);
  return $pos.index() === 0 && LIST_ITEMS.has($pos.parent.type.name) ? pos - 1 : pos;
}

function rowPos(entry: Entry, row: number): number {
  let pos = entry.pos + 1;
  for (let r = 0; r < row && r < entry.node.childCount; r++) pos += entry.node.child(r).nodeSize;
  return pos;
}

function headerRowsOf(table: ProseMirrorNode): number {
  let n = 0;
  for (let r = 0; r < table.childCount; r++) {
    const row = table.child(r);
    let header = row.childCount > 0;
    row.forEach((cell) => {
      if (cell.type.spec.tableRole !== "header_cell") header = false;
    });
    if (!header) break;
    n++;
  }
  return n;
}

/* ───────────────────────────── the gaps ───────────────────────────── */

const GAP = "data-page-gap";
const CLONE = "data-page-clone";

interface GapSpec {
  /** The gap's height: a block gap is measured from this. */
  pageGap: number;
}

/** A page's gap in a table of contents: before entry `entry` (how many are on the pages before), `height` tall. */
export interface EntryGap {
  entry: number;
  height: number;
}

const entryGapOf = (spec: unknown): EntryGap | undefined =>
  (spec as { entryGap?: EntryGap } | null)?.entryGap;
const isEntryGap = (spec: unknown): boolean => typeof entryGapOf(spec) === "object";

/** A table of contents' page gaps, from the decorations on it. */
export const entryGapsOf = (decorations: readonly Decoration[]): EntryGap[] =>
  decorations.flatMap((d) => {
    const gap = (d.spec as { entryGap?: EntryGap }).entryGap;
    return gap ? [gap] : [];
  });

/** A table of contents' entries as lines, top to bottom (y as drawn). */
function entriesOf(el: HTMLElement, y: (v: number) => number): Line[] {
  return [...el.querySelectorAll<HTMLElement>("[data-toc-line], [data-toc-empty]")].flatMap(
    (entry) => {
      const box = entry.getBoundingClientRect();
      return box.height > 0 ? [{ top: y(box.top), bottom: y(box.bottom) }] : [];
    },
  );
}

function gapBlock(height: number): HTMLElement {
  const el = document.createElement("div");
  el.setAttribute(GAP, "");
  el.setAttribute("aria-hidden", "true");
  el.style.cssText = `height:${height}px;pointer-events:none;user-select:none`;
  return el;
}

function gapRow(height: number, columns: number): HTMLElement {
  const row = document.createElement("tr");
  row.setAttribute(GAP, "");
  row.setAttribute("aria-hidden", "true");
  row.style.cssText = "pointer-events:none;user-select:none";
  const cell = row.appendChild(document.createElement("td"));
  cell.colSpan = Math.max(1, columns);
  // Its height as a variable too, for printing, where the pages have no desk between them (doc-print.tsx).
  cell.style.cssText = `height:${height}px;--page-gap-h:${height}px;padding:0;border:0;background:none`;
  return row;
}

/** A header row drawn again on the next page: a copy of the row as it's drawn, never edited. */
function copyOfRow(row: HTMLElement): HTMLElement {
  const copy = row.cloneNode(true) as HTMLElement;
  copy.setAttribute(CLONE, "");
  copy.setAttribute("aria-hidden", "true");
  copy.style.pointerEvents = "none";
  copy.style.userSelect = "none";
  for (const el of copy.querySelectorAll(".column-resize-handle")) el.remove();
  for (const el of copy.querySelectorAll(".selectedCell")) el.classList.remove("selectedCell");
  copy.removeAttribute("data-label");
  return copy;
}

/** Gap heights in keys, to a 64th of a pixel as the browser lays out. */
const keyOf = (height: number) => Math.round(height * 64);

const blockGap = (at: number, height: number) =>
  Decoration.widget(at, () => gapBlock(height), {
    side: -1,
    ignoreSelection: true,
    key: `page-gap ${keyOf(height)}`,
    pageGap: height,
  } satisfies GapSpec & Record<string, unknown>);

const isGap = (spec: Partial<GapSpec>) => typeof spec.pageGap === "number";

/* ───────────────────────────── measuring ───────────────────────────── */

interface Measured extends PageBlock {
  entry: Entry;
  el: HTMLElement;
  lineBoxes?: Line[];
}

/** A footnote as it's measured for paginate, and where its reference is. */
interface MeasuredNote extends PageNote {
  pos: number;
}

/** Each block's height when it was last measured, at 100%, with no gaps in it, and its notes' lines. */
const heights = new WeakMap<
  HTMLElement,
  { height: number; notes: readonly (readonly number[])[] }
>();

const NO_NOTES: readonly NoteAt[] = [];

/** The notes with references in [from, to), from all of them in order. */
function notesWithin(notes: readonly NoteAt[], from: number, to: number): readonly NoteAt[] {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid]!.pos < from) lo = mid + 1;
    else hi = mid;
  }
  let end = lo;
  while (end < notes.length && notes[end]!.pos < to) end++;
  return end > lo ? notes.slice(lo, end) : NO_NOTES;
}

const sameLines = (a: readonly number[], b: readonly number[]) =>
  a === b || (a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) <= 0.5 / 64));

/** The first position of the line drawn below `threshold` in a text block (y as drawn). */
function lineStart(
  view: EditorView,
  entry: Entry,
  threshold: number,
  y: (v: number) => number,
): number {
  let lo = entry.pos + 1;
  let hi = entry.pos + entry.node.nodeSize - 1;
  const notes = notesWithin(footnotesOf(view.state), lo, hi);
  while (lo < hi) {
    const half = (lo + hi) >> 1;
    // A footnote is one thing on its line: a place in it is the reference's.
    const note = notes.find((n) => n.pos < half && half < n.pos + n.node.nodeSize);
    const mid = note ? note.pos : half;
    const c = view.coordsAtPos(mid, 1);
    if (y((c.top + c.bottom) / 2) >= threshold) hi = mid;
    else lo = note ? note.pos + note.node.nodeSize : mid + 1;
  }
  return lo;
}

/** Lines as they'd be with no gaps drawn in the text: each moved up by the gaps above it. */
function withoutGaps(lines: Line[], gaps: readonly Line[]): Line[] {
  if (gaps.length === 0) return lines;
  return lines.map((line) => {
    let up = 0;
    for (const g of gaps) if (g.bottom <= line.top + 0.5) up += g.bottom - g.top;
    return { top: line.top - up, bottom: line.bottom - up };
  });
}

/** Which row of a table starts at `pos`: -1 if none does. */
function rowIndexAt(table: ProseMirrorNode, tablePos: number, pos: number): number {
  if (!isTable(table)) return -1;
  let at = tablePos + 1;
  for (let r = 0; r < table.childCount; r++) {
    if (at === pos) return r;
    at += table.child(r).nodeSize;
  }
  return -1;
}

interface LaidOut {
  pages: readonly PageMark[];
  decorations: DecorationSet;
  todo: Todo | null;
}

/** Whether a page starts inside the block from `from` to `to` (one that starts at its top doesn't). */
function startsInside(pages: readonly PageMark[], from: number, to: number): boolean {
  let lo = 0;
  let hi = pages.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pages[mid]!.pos <= from) lo = mid + 1;
    else hi = mid;
  }
  return lo < pages.length && pages[lo]!.pos < to;
}

/**
 * Whether a change of text left every page where it was, seen without laying anything out: each block
 * it touched is as tall as when it was last measured, and no page starts inside one. Typing that wraps
 * no new line is that, and it's most keys: nothing is measured, and no gap is touched.
 */
function unchanged(view: EditorView, layout: PageLayoutState, todo: Todo, scale: number): boolean {
  if (!todo.inline) return false;
  const touched = blocksTouching(view.state.doc, todo.from, todo.to, QUICK_BLOCKS);
  if (touched.length === 0 || touched.length > QUICK_BLOCKS) return false;
  const notes = footnotesOf(view.state);
  const measureNote = notes.length
    ? noteMeasurer(view, layout.geometry?.textWidth ?? 0, scale)
    : null;
  for (const entry of touched) {
    const el = view.nodeDOM(entry.pos);
    const was = el instanceof HTMLElement ? heights.get(el) : undefined;
    if (!(el instanceof HTMLElement) || was === undefined) return false;
    // Its notes as tall as they were: only one whose own text was typed in is measured.
    const own = notesWithin(notes, entry.pos, entry.pos + entry.node.nodeSize);
    if (own.length !== was.notes.length) return false;
    if (own.some((note, i) => !sameLines(measureNote!(note.node), was.notes[i]!))) return false;
    // A note of its that runs on: what's left for it hangs on the line its reference is on.
    if (own.length && runsOn(layout.pages, own)) return false;
    // A page starting inside it: its lines can move across the page's start with no change of height.
    // (Its gap may be gone already, mapped away with the text it was in.)
    if (startsInside(layout.pages, entry.pos, entry.pos + entry.node.nodeSize)) return false;
    if (Math.abs(el.getBoundingClientRect().height / scale - was.height) > 0.5 / 64) return false;
  }
  return true;
}

/** Whether a page carries over any of these notes. */
const runsOn = (pages: readonly PageMark[], notes: readonly NoteAt[]) =>
  pages.some((page) => page.carried?.some((c) => notes.some((note) => note.pos === c.pos)));

/**
 * One turn of layout: from the page before the change, measuring as it goes, until two pages start
 * where they did, the time is up, or the document ends. Read-only on the page, but for the gaps hidden
 * while a block is measured: what it returns is dispatched.
 */
export function layOut(
  view: EditorView,
  layout: PageLayoutState,
  until: () => boolean,
): LaidOut | null {
  const { doc } = view.state;
  const geometry = layout.geometry;
  const todo = current(layout);
  if (!geometry || !todo) return null;
  const old = layout.pages;
  const first = old.length === 0;
  const scale = geometry.scale > 0 ? geometry.scale : 1;

  // Text typed with no new line: every page stands, and nothing is measured.
  if (!first && unchanged(view, layout, todo, scale))
    return { pages: old, decorations: layout.decorations, todo: todo.then };

  const rootTop = view.dom.getBoundingClientRect().top;
  const y = (v: number) => (v - rootTop) / scale;

  // The page to start from: the one before the change's page. Its start, and the text above it, are as
  // they were: a block's top, or a line or a table row inside one, from which paginate goes on.
  let r = 0;
  // A page that's all note starts where the next one does, and their gaps are drawn as one before the last:
  // laying out from there has that one drawn already.
  const noteOnly = (i: number) =>
    old[i]!.kind !== "within" &&
    old[i + 1]?.pos === old[i]!.pos &&
    old[i + 1]!.kind === old[i]!.kind;
  let from: PageStart | undefined;
  let startPos = 0;
  if (!first) {
    let lo = 0;
    let hi = old.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (old[mid]!.pos <= todo.from) lo = mid;
      else hi = mid - 1;
    }
    for (r = Math.max(0, lo - 1); r > 0; r--) {
      const page = old[r]!;
      if (noteOnly(r)) continue;
      if (page.kind === "block") {
        startPos = page.pos;
        break;
      }
      if (page.kind === "within" || page.kind === "end") continue;
      const $page = doc.resolve(page.pos);
      if ($page.depth === 0) continue;
      const blockPos = $page.before();
      // The row it starts at, from the table; the line, as the page was laid out (nothing above it changed).
      const at =
        page.kind === "row"
          ? rowIndexAt($page.parent, blockPos, page.pos)
          : $page.parent.isTextblock
            ? (page.line ?? -1)
            : -1;
      if (at >= 1) {
        startPos = blockPos;
        from = page.kind === "row" ? { block: 0, row: at } : { block: 0, line: at };
        break;
      }
    }
  }
  const walk = blocksFrom(doc, startPos);
  const entries: Entry[] = [];
  const pull = (i: number): Entry | undefined => {
    while (entries.length <= i) {
      const next = walk.next();
      if (next.done) return undefined;
      entries.push(next.value);
    }
    return entries[i];
  };
  const start = pull(0);
  // A page that no longer starts at a block (it shouldn't happen): lay out the whole document.
  if (!start || (r > 0 && start.pos !== startPos))
    return r > 0 ? layOut(view, { ...layout, pages: [] }, until) : null;

  // The block gaps drawn after the start, in order: measuring takes them back out.
  const drawn = layout.decorations
    .find(startPos + 1, doc.content.size)
    .filter((d) => isGap(d.spec as Partial<GapSpec>))
    .sort((a, b) => a.from - b.from);
  let next = 0;
  let removed = 0;
  let origin = 0;
  let flowBottom = 0;
  const measured: Measured[] = [];
  const notes = footnotesOf(view.state);
  const measureNote = notes.length ? noteMeasurer(view, geometry.textWidth, scale) : null;
  /*
   * A page's start inside a text block whose text changed since its gaps were drawn may no longer be at
   * a line's start: it would break the line it's in short, and the layout would keep it there. So such
   * a block's gaps are hidden while it's measured, its lines wrapping as they do with no page start in
   * them, and put back before this turn ends, before the frame paints (ProseMirror ignores a widget's
   * own changes). Any other block's gaps are at its lines' starts: they're measured where they are and
   * taken out, so the page isn't laid out again for them.
   */
  const hidden: HTMLElement[] = [];
  const work = rangesOf(todo);
  const changed = (entry: Entry) => {
    const end = entry.pos + entry.node.nodeSize;
    return work.some((w) => entry.pos <= w.to && end >= w.from);
  };

  const measure = (i: number): Measured | undefined => {
    if (measured[i]) return measured[i];
    for (let k = measured.length; k <= i; k++) {
      const entry = pull(k);
      if (!entry) return undefined;
      const el = view.nodeDOM(entry.pos);
      if (!(el instanceof HTMLElement)) return undefined;
      let shown: Line[] = [];
      if (entry.node.isTextblock || isContents(entry.node)) {
        const inside = el.querySelectorAll<HTMLElement>(`[${GAP}]`);
        if (inside.length > 0 && changed(entry))
          for (const gap of inside) {
            gap.style.display = "none";
            hidden.push(gap);
          }
        else
          shown = [...inside].map((gap) => {
            const box = gap.getBoundingClientRect();
            return { top: y(box.top), bottom: y(box.bottom) };
          });
      }
      // Gaps above the block: the ones between it and the block before.
      while (next < drawn.length && drawn[next]!.from <= entry.pos)
        removed += (drawn[next++]!.spec as GapSpec).pageGap;
      const end = entry.pos + entry.node.nodeSize;
      while (next < drawn.length && drawn[next]!.from < end) next++;
      const rect = el.getBoundingClientRect();
      const top = y(rect.top);
      const drawnHeight = y(rect.bottom) - top;
      if (k === 0) origin = top;
      const flowTop = top - origin - removed;
      let height = drawnHeight - shown.reduce((sum, g) => sum + g.bottom - g.top, 0);
      const block: Measured = { entry, el, height };
      const own = notesWithin(notes, entry.pos, end);
      if (isTable(entry.node)) {
        const rows = measureRows(el, entry.node, y);
        if (rows) {
          height = drawnHeight - rows.drawnGaps;
          block.rows = { heights: rows.heights, headerRows: headerRowsOf(entry.node) };
        }
      } else if (isContents(entry.node)) {
        const flowHeight = height;
        block.lines = () => lineBottoms(withoutGaps(entriesOf(el, y), shown), top, flowHeight);
      } else if (entry.node.type.name === "paragraph") {
        const flowHeight = height;
        block.lines = () => {
          // As drawn, for finding a line's first character; without the gaps, for paginate.
          const boxes = linesOf(el, y, shown);
          block.lineBoxes = boxes;
          return lineBottoms(withoutGaps(boxes, shown), top, flowHeight);
        };
      }
      block.height = Math.max(0, height);
      block.space = k === 0 ? 0 : Math.max(0, flowTop - flowBottom);
      block.keepWithNext = entry.node.type.name === "heading";
      block.breakBefore = entry.breakBefore;
      flowBottom = flowTop + block.height;
      removed += drawnHeight - block.height;
      if (own.length) {
        const rows = block.rows?.heights;
        block.notes = own.map(({ pos, node }): MeasuredNote => ({
          pos,
          lines: measureNote!(node),
          at: () =>
            rows ? middleOfRow(entry, rows, pos) : middleOf(view, pos, y) - top - above(pos),
        }));
      }
      /** How much of the gaps drawn in a paragraph are above the reference at `pos`. */
      const above = (pos: number) => {
        if (!shown.length) return 0;
        const at = middleOf(view, pos, y);
        return shown.reduce((sum, g) => (g.bottom <= at ? sum + g.bottom - g.top : sum), 0);
      };
      heights.set(el, {
        height: block.height,
        notes: block.notes?.map((note) => note.lines) ?? [],
      });
      measured[k] = block;
    }
    return measured[i];
  };

  /** The first position of a paragraph's line `line`, from its lines as measured: null if there's none. */
  const lineAt = (block: Measured, line: number): number | null => {
    const above = block.lineBoxes?.[line - 1];
    const below = block.lineBoxes?.[line];
    if (!above || !below) return null;
    return lineStart(view, block.entry, (above.bottom + below.top) / 2, y);
  };

  // A new page as a mark in the document.
  const placeOf = ({ start: at, gap }: LaidOutPage): PageMark => {
    const block = measure(at.block);
    if (!block) return { pos: doc.content.size, kind: "end", gap };
    const { entry } = block;
    if (at.row !== undefined) {
      const pos = rowPos(entry, at.row);
      if (at.within) return { pos, kind: "within", gap };
      const header = headerOf(entry, at.row, block.rows?.headerRows ?? 0);
      return header === undefined ? { pos, kind: "row", gap } : { pos, kind: "row", gap, header };
    }
    // A table of contents' page starts at an entry: the block's position, and how many entries are before.
    if (isContents(entry.node) && at.line !== undefined)
      return at.within
        ? { pos: entry.pos, kind: "within", gap }
        : { pos: entry.pos, kind: "line", gap, line: at.line };
    const pos = at.line !== undefined ? lineAt(block, at.line) : null;
    if (at.within) return { pos: pos ?? entry.pos, kind: "within", gap };
    if (pos !== null) return { pos, kind: "line", gap, line: at.line };
    return { pos: entry.pos, kind: "block", gap };
  };
  const markOf = (page: LaidOutPage): PageMark => {
    const mark = placeOf(page);
    if (page.carried)
      mark.carried = page.carried.map((c) => ({ pos: posOf(c.note), from: c.from }));
    return mark;
  };
  const posOf = (note: PageNote) => (note as MeasuredNote).pos;
  /** The notes at a page's foot, once the layout is past it. */
  const withNotes = (mark: PageMark, page: LaidOutPage | undefined): PageMark => {
    const { notes: _, ...rest } = mark;
    if (!page?.notes?.length) return rest;
    return {
      ...rest,
      notes: page.notes.map((part) => ({ pos: posOf(part.note), from: part.from, to: part.to })),
    };
  };

  const marks: PageMark[] = [];
  let matched = -1;
  let stop: { match: number } | { budget: true } | null = null;
  // The work this turn does: the change's, and the work after it once the pages get there.
  let to = todo.to;
  let then = todo.then;
  const findOld = (mark: PageMark): number => {
    let lo = r + 1;
    let hi = old.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const p = old[mid]!;
      if (p.pos < mark.pos) lo = mid + 1;
      else if (p.pos > mark.pos) hi = mid - 1;
      else {
        // Pages that start at one place: a block's, and pages within it.
        let k = mid;
        while (k > r + 1 && old[k - 1]!.pos === mark.pos) k--;
        for (; k < old.length && old[k]!.pos === mark.pos; k++)
          if (samePage(old[k]!, mark)) return k;
        return -1;
      }
    }
    return -1;
  };

  // The notes carried to the page it starts from, measured as the rest are.
  const carried = (old[r]?.carried ?? []).flatMap((c): CarriedNote[] => {
    const note = footnoteAt(view.state, c.pos);
    if (!note || !measureNote) return [];
    const carriedNote: MeasuredNote = { pos: c.pos, at: 0, lines: measureNote(note.node) };
    return [{ note: carriedNote, from: c.from }];
  });
  const { first: one = { textHeight: geometry.textHeight, gap: geometry.gap } } = geometry;
  let laid: LaidOutPage[] = [];
  try {
    laid = paginate(
      (i) => measure(i),
      (page) => (page === 0 ? one.textHeight : geometry.textHeight),
      {
        gap: (page) => (page === 0 ? one.gap : geometry.gap),
        // The page it starts from: page 1 has its own height.
        page: r,
        ...(from ? { from } : {}),
        ...(carried.length ? { carried } : {}),
        until: (page, index) => {
          if (index === 0) return false;
          const mark = markOf(page);
          marks.push(mark);
          while (then && mark.pos >= then.from) {
            to = Math.max(to, then.to);
            then = then.then;
          }
          if (mark.pos > to) {
            const j = findOld(mark);
            if (j > 0 && matched >= 0 && matched === j - 1) {
              stop = { match: j };
              return true;
            }
            // A page inside a block taller than one says nothing of how far down it the block is now.
            matched = mark.kind === "within" ? -1 : j;
          } else matched = -1;
          // A turn out of time stops once it has laid out a page past where the last one stopped.
          if ((first && index >= FIRST_PAGES) || (until() && mark.pos > todo.from)) {
            stop = { budget: true };
            return true;
          }
          return false;
        },
      },
    );
  } finally {
    for (const gap of hidden) gap.style.display = "";
  }

  // What changes: the new pages, and the gaps of the old ones they replace.
  const ended = stop as { match: number } | { budget: true } | null;
  // A page's notes are known once the next page starts: not yet those of the last page of a turn cut short,
  // which keeps the ones drawn there now.
  for (let i = 0; i < marks.length; i++) {
    const cut = ended && "budget" in ended && i === marks.length - 1;
    marks[i] = cut ? standIn(marks[i]!, old) : withNotes(marks[i]!, laid[i + 1]);
  }
  const top: PageMark = first ? { pos: start.pos, kind: "block", gap: 0 } : old[r]!;
  const head = [...old.slice(0, first ? 0 : r), withNotes(top, laid[0])];
  let fresh: PageMark[];
  let pages: PageMark[];
  let bound: number;
  /** The gaps of a table of contents, from this entry on, that belong to the old pages kept. */
  let kept: { pos: number; entry: number } | null = null;
  let nextTodo: Todo | null = null;
  if (ended && "match" in ended) {
    // The last new page is the old page `match`: from there on the old layout stands.
    fresh = marks.slice(0, -1);
    pages = [...head, ...fresh, ...old.slice(ended.match)];
    const met = old[ended.match]!;
    // A table of contents' page: the gaps on it before that page are the new pages' to draw again.
    if (met.kind === "line" && isContentsAt(doc, met.pos)) {
      bound = met.pos + 1;
      kept = { pos: met.pos, entry: met.line ?? 0 };
    } else bound = anchorAt(doc, met.pos);
    nextTodo = then;
  } else if (ended) {
    fresh = marks;
    const last = marks[marks.length - 1]!;
    pages = [...head, ...fresh, ...old.slice(r + 1).filter((p) => p.pos > last.pos)];
    bound = (last.kind === "block" ? anchorAt(doc, last.pos) : last.pos) + 1;
    nextTodo = { from: last.pos, to: Math.max(to, last.pos), inline: false, then };
  } else {
    fresh = marks;
    pages = [...head, ...fresh];
    bound = doc.content.size + 1;
  }
  // The gaps after the start of the page it began at (that page's own stays, as the pages before it).
  const keep = r > 0 ? old[r]!.pos : startPos;
  // A table of contents' gaps are on the block, from its position: laid out from its top, they're redrawn too.
  const keptGap = (d: Decoration) =>
    kept !== null && d.from === kept.pos && (entryGapOf(d.spec)?.entry ?? -1) >= kept.entry;
  const doomed = layout.decorations
    .find(keep, bound)
    .filter(
      (d) =>
        (d.from > keep || (d.from === keep && isEntryGap(d.spec))) && d.from < bound && !keptGap(d),
    );
  // A gap drawn again where it was, as tall, stays as it is: the page's DOM changes only where a page moved.
  // Pages that start at one place (all but the last of them all note) have one gap, as tall as all of theirs.
  const added = new Map<string, Decoration>();
  let tall = 0;
  fresh.forEach((mark, i) => {
    const after = pages[head.length + i + 1];
    tall += mark.gap;
    if (
      after &&
      after.pos === mark.pos &&
      after.kind === mark.kind &&
      after.line === mark.line &&
      mark.kind !== "within"
    ) {
      // The last of them may be the old page the new ones met: its gap is drawn already.
      return;
    }
    for (const deco of gapsFor(view, { ...mark, gap: tall }, measured, entries))
      added.set(sameGap(deco), deco);
    tall = 0;
  });
  const dropped = doomed.filter((deco) => !added.delete(sameGap(deco)));
  return {
    pages,
    decorations:
      dropped.length || added.size
        ? layout.decorations.remove(dropped).add(doc, [...added.values()])
        : layout.decorations,
    todo: nextTodo,
  };
}

/** The middle of the reference at `pos`, as drawn (y). */
function middleOf(view: EditorView, pos: number, y: (v: number) => number): number {
  const ref = view.nodeDOM(pos);
  if (!(ref instanceof HTMLElement)) return 0;
  const box = ref.getBoundingClientRect();
  return y((box.top + box.bottom) / 2);
}

/** The middle of the table row a reference is in, from the table's top. */
function middleOfRow(table: Entry, rows: readonly number[], pos: number): number {
  let top = 0;
  for (let r = 0; r < rows.length; r++) {
    if (r === rows.length - 1 || rowPos(table, r + 1) > pos) return top + rows[r]! / 2;
    top += rows[r]!;
  }
  return top;
}

/** A page whose notes aren't laid out yet, with the notes drawn on the pages there now from its start on. */
function standIn(page: PageMark, old: readonly PageMark[]): PageMark {
  const next = old.find((p) => p.pos > page.pos);
  const notes: NoteMark[] = [];
  for (const { notes: drawn = [] } of old)
    for (const part of drawn) {
      const here = part.from === 0 && part.pos >= page.pos && (!next || part.pos < next.pos);
      if (here || page.carried?.some((c) => c.pos === part.pos && c.from === part.from))
        notes.push(part);
    }
  return notes.length ? { ...page, notes } : page;
}

const sameParts = <T extends { pos: number; from: number; to?: number }>(
  a: readonly T[] = [],
  b: readonly T[] = [],
) =>
  a.length === b.length &&
  a.every((n, i) => n.pos === b[i]!.pos && n.from === b[i]!.from && n.to === b[i]!.to);

/** Two pages that start at one place, after as tall a gap, the same header rows drawn above and notes to finish. */
const samePage = (a: PageMark, b: PageMark) =>
  a.pos === b.pos &&
  a.kind === b.kind &&
  keyOf(a.gap) === keyOf(b.gap) &&
  a.line === b.line &&
  a.header === b.header &&
  sameParts(a.carried, b.carried);

function samePages(a: readonly PageMark[], b: readonly PageMark[]): boolean {
  return (
    a.length === b.length &&
    a.every((p, i) => samePage(p, b[i]!) && sameParts(p.notes, b[i]!.notes))
  );
}

/** A gap widget's place and key: two with the same draw the same. */
const sameGap = (deco: Decoration) => `${deco.from} ${(deco.spec as { key?: string }).key}`;

/** A table's rows as drawn, the gap rows and repeated headers taken out. */
function measureRows(
  el: HTMLElement,
  table: ProseMirrorNode,
  y: (v: number) => number,
): { heights: number[]; drawnGaps: number } | null {
  const body = (el as HTMLTableElement).tBodies?.[0];
  if (!body) return null;
  const top = y(el.getBoundingClientRect().top);
  let drawnGaps = 0;
  const bottoms: number[] = [];
  for (const row of body.children) {
    const r = row.getBoundingClientRect();
    if (row.hasAttribute(GAP) || row.hasAttribute(CLONE)) {
      drawnGaps += y(r.bottom) - y(r.top);
      continue;
    }
    bottoms.push(y(r.bottom) - top - drawnGaps);
  }
  if (bottoms.length !== table.childCount) return null;
  return { heights: bottoms.map((b, i) => b - (i > 0 ? bottoms[i - 1]! : 0)), drawnGaps };
}

/** Header rows' ids, so a changed header row is copied again rather than kept. */
const rowIds = new WeakMap<ProseMirrorNode, number>();
let lastRowId = 0;
const idOf = (node: ProseMirrorNode) => {
  let id = rowIds.get(node);
  if (id === undefined) rowIds.set(node, (id = ++lastRowId));
  return id;
};

/** The header rows a table's page that starts at `row` draws again, as their ids: undefined for none. */
function headerOf(entry: Entry, row: number, headerRows: number): string | undefined {
  const ids: number[] = [];
  for (let h = 0; h < headerRows && h < row; h++) ids.push(idOf(entry.node.child(h)));
  return ids.length > 0 ? ids.join(" ") : undefined;
}

/** The widgets that draw a new page's gap. */
function gapsFor(
  view: EditorView,
  mark: PageMark,
  measured: Measured[],
  entries: Entry[],
): Decoration[] {
  if (mark.kind === "within" || mark.kind === "end" || mark.gap <= 0) return [];
  // In a table of contents: on the block, which draws it before the entry the page starts at.
  const contents = entries.find((e) => e.pos === mark.pos && isContents(e.node));
  if (contents && mark.kind === "line")
    return [
      Decoration.node(
        contents.pos,
        contents.pos + contents.node.nodeSize,
        {},
        {
          key: `entry-gap ${mark.line} ${keyOf(mark.gap)}`,
          entryGap: { entry: mark.line ?? 0, height: mark.gap },
        },
      ),
    ];
  if (mark.kind === "line") {
    return [
      Decoration.widget(mark.pos, () => gapBlock(mark.gap), {
        side: -1,
        ignoreSelection: true,
        key: `page-gap ${keyOf(mark.gap)}`,
        pageGap: mark.gap,
      }),
    ];
  }
  const entry = entries.find((e) =>
    mark.kind === "block"
      ? e.pos === mark.pos
      : e.pos < mark.pos && mark.pos < e.pos + e.node.nodeSize,
  );
  if (!entry) return [];
  if (mark.kind === "block") return [blockGap(anchorOf(entry), mark.gap)];
  // A table row: the gap as a row, then the header rows again.
  const table = entry.node;
  const columns = TableMap.get(table).width;
  const widgets = [
    Decoration.widget(mark.pos, () => gapRow(mark.gap, columns), {
      side: -3,
      ignoreSelection: true,
      key: `page-gap-row ${columns} ${keyOf(mark.gap)}`,
      pageGap: mark.gap,
    }),
  ];
  const block = measured.find((m) => m.entry === entry);
  const header = block?.rows?.headerRows ?? 0;
  for (let h = 0; h < header && rowPos(entry, h) < mark.pos; h++) {
    const dom = view.nodeDOM(rowPos(entry, h));
    if (!(dom instanceof HTMLElement)) continue;
    const copy = copyOfRow(dom);
    widgets.push(
      Decoration.widget(mark.pos, () => copy.cloneNode(true) as HTMLElement, {
        side: -2,
        ignoreSelection: true,
        key: `page-header ${idOf(table.child(h))} ${h}`,
      }),
    );
  }
  return widgets;
}

/* ───────────────────────────── the plugin ───────────────────────────── */

type Idle = { timeRemaining: () => number };
const whenIdle = (run: (idle: Idle) => void): (() => void) => {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(run, { timeout: 400 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(() => run({ timeRemaining: () => TURN_MS }), 16);
  return () => clearTimeout(id);
};

/** Lays the pages out after each frame that needs it, a turn at a time. */
class PageLayoutView {
  private cancel: (() => void) | null = null;
  private frame = 0;
  private wait: ReturnType<typeof setTimeout> | null = null;
  /** When the text last changed, and whether the layout since is going on past the change's pages. */
  private changed = -Infinity;
  private continuing = false;
  private readonly onFonts = () => {
    forgetNoteLines();
    if (!this.view.isDestroyed)
      this.view.dispatch(this.view.state.tr.setMeta(pageLayoutKey, { relayout: true }));
  };

  constructor(
    private view: EditorView,
    /** Says the layout is done where no transaction does. */
    private readonly done: () => void,
  ) {
    document.fonts?.addEventListener?.("loadingdone", this.onFonts);
    this.update(view);
  }

  update(view: EditorView, prev?: EditorState): void {
    this.view = view;
    if (prev && prev.doc !== view.state.doc) {
      this.changed = performance.now();
      this.continuing = false;
      // The change's own pages are laid out after the next frame: only the pages past them wait.
      if (this.wait) clearTimeout(this.wait);
      this.wait = null;
    }
    const layout = pageLayoutKey.getState(view.state);
    if (layout?.geometry && pending(layout)) this.schedule();
    else {
      this.stop();
      this.mark("done");
    }
  }

  /** Whether the layout is done, on the text, for the tests and anyone waiting on it. */
  private mark(value: "done" | "pending") {
    if (this.view.dom.getAttribute("data-layout") !== value)
      this.view.dom.setAttribute("data-layout", value);
  }

  private schedule() {
    if (this.frame || this.cancel || this.wait) return;
    this.mark("pending");
    // After the frame that drew the change, when the browser is idle: never in the keystroke's frame.
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.cancel = whenIdle((idle) => {
        this.cancel = null;
        this.turn(idle);
      });
    });
  }

  private turn(idle: Idle) {
    const { view } = this;
    if (view.isDestroyed) return;
    const layout = pageLayoutKey.getState(view.state);
    const todo = layout ? current(layout) : null;
    if (!layout?.geometry || !todo) return;
    // Mid-composition (an accent, an IME): the text under the caret isn't to be redrawn yet.
    if (view.composing) {
      this.schedule();
      return;
    }
    const began = performance.now();
    // The pages past the change's wait until the typing pauses.
    const quiet = performance.now() - this.changed;
    if (this.continuing && quiet < QUIET_MS) {
      this.wait = setTimeout(() => {
        this.wait = null;
        this.schedule();
      }, QUIET_MS - quiet);
      return;
    }
    const budget = Math.min(TURN_MS, Math.max(2, idle.timeRemaining()));
    // Nothing to lay out (it shouldn't happen): the pages stand as they are, and the layout is done.
    const laidOut = layOut(view, layout, () => performance.now() - began >= budget) ?? {
      pages: layout.pages,
      decorations: layout.decorations,
      todo: null,
    };
    this.continuing = laidOut.todo !== null;
    // Every page where it was: nothing to dispatch, and the work after this one is next.
    if (
      laidOut.todo === todo.then &&
      laidOut.decorations === layout.decorations &&
      samePages(laidOut.pages, layout.pages)
    ) {
      settled.add(todo);
      if (laidOut.todo) this.schedule();
      else {
        this.mark("done");
        this.done();
      }
      return;
    }
    view.dispatch(view.state.tr.setMeta(pageLayoutKey, { laidOut }).setMeta("addToHistory", false));
    if (layout.follow) this.follow();
  }

  /**
   * The caret back in view when the pages moved it off the desk: the desk scrolls by as little as it
   * takes to show the caret's line, as ProseMirror's scrollIntoView would, but nothing around the desk
   * moves (that one scrolls every scrolling ancestor, the shell's frame included). The caret itself is
   * followed, not its block: a paragraph can run over several pages.
   */
  private follow() {
    const { view } = this;
    if (view.isDestroyed) return;
    const desk = view.dom.closest<HTMLElement>("[data-doc-desk]");
    if (!desk) return;
    const caret = view.coordsAtPos(view.state.selection.head);
    const top = deskTop(desk);
    const { bottom } = desk.getBoundingClientRect();
    if (caret.top < top) desk.scrollTop -= top - caret.top + FOLLOW_MARGIN;
    else if (caret.bottom > bottom) desk.scrollTop += caret.bottom - bottom + FOLLOW_MARGIN;
  }

  private stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.cancel?.();
    this.cancel = null;
    if (this.wait) clearTimeout(this.wait);
    this.wait = null;
  }

  destroy(): void {
    this.stop();
    document.fonts?.removeEventListener?.("loadingdone", this.onFonts);
  }
}

/** The paged view's layout: the pages' gaps as decorations, laid out after the frame. */
export const PageLayout = Extension.create({
  name: "pageLayout",

  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin<PageLayoutState>({
        key: pageLayoutKey,
        state: {
          init: () => NONE,
          apply: (tr, value, _old, newState) => apply(tr, value, newState),
        },
        props: {
          decorations: (state) => pageLayoutKey.getState(state)?.decorations,
        },
        view: (view) => new PageLayoutView(view, () => editor.emit("pagesDone", undefined)),
      }),
    ];
  },
});
