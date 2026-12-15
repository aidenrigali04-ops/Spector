import { paginate, type LaidOutPage, type PageBlock, type PageStart } from "@spector/core/docs";
import { Extension, type Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { TableMap } from "@tiptap/pm/tables";
import { DocAttrStep, type Mapping } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { scrollWithin } from "@/lib/scroll-within";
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
 * and stops once two pages in a row start where they did. A turn takes a few milliseconds; when a
 * change moves the pages after it, those past the first turn's wait until the typing pauses. On
 * opening, pages 1 to 3 are laid out first and the rest in idle time. Pageless, or a desk too narrow for a whole
 * page, has no pages: the plugin draws nothing. Heights are pixels at 100%; the zoom scales the sheet.
 */

/** The page the editor lays out on, in pixels at 100%: null on Pageless or a narrow desk. */
export interface PageGeometry {
  /** A page's text height. */
  textHeight: number;
  /** From one page's text to the next page's: foot margin, the desk between, head margin. */
  gap: number;
  /** The text's width: a change moves every line. */
  textWidth: number;
  /** The zoom the sheet is drawn at: measurements are divided by it. */
  scale: number;
}

type PageKind = "block" | "line" | "row" | "within";

/** A page of the layout: where its text starts in the document, and the gap drawn before it. */
export interface PageMark {
  /** A block's position, a line's first character's, or a table row's. */
  pos: number;
  kind: PageKind;
  gap: number;
}

/** Where the layout must be done again: from the page before `from`, until it matches past `to`. */
interface Todo {
  from: number;
  to: number;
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
  | { laidOut: { pages: PageMark[]; decorations: DecorationSet; todo: Todo | null } };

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
const pending = (layout: PageLayoutState) => layout.todo !== null && !settled.has(layout.todo);

/** Lays the text out on these pages, or on none (Pageless, or a desk too narrow for a whole page). */
export function setPageGeometry(editor: Editor, geometry: PageGeometry | null): void {
  if (editor.isDestroyed) return;
  const now = pageLayoutKey.getState(editor.state)?.geometry ?? null;
  if (sameGeometry(now, geometry) && now?.scale === geometry?.scale) return;
  editor.view.dispatch(editor.state.tr.setMeta(pageLayoutKey, { geometry }));
}

function sameGeometry(a: PageGeometry | null, b: PageGeometry | null): boolean {
  if (!a || !b) return a === b;
  return a.textHeight === b.textHeight && a.gap === b.gap && a.textWidth === b.textWidth;
}

/* ───────────────────────────── changes ───────────────────────────── */

/** The part of the document a transaction changed, in its new positions: null if none. */
export function touchedRange(tr: Transaction): Todo | null {
  if (!tr.docChanged) return null;
  let from = Infinity;
  let to = -Infinity;
  tr.steps.forEach((step, i) => {
    const after = tr.mapping.slice(i);
    const size = tr.docs[i]!.content.size;
    // Attribute and mark steps move no positions, but they change how the text is drawn.
    const { from: a, to: b, pos } = step as unknown as { from?: number; to?: number; pos?: number };
    const start = step instanceof DocAttrStep ? 0 : (a ?? pos ?? 0);
    const end = step instanceof DocAttrStep ? size : (b ?? (pos !== undefined ? pos + 1 : size));
    from = Math.min(from, after.map(start, -1));
    to = Math.max(to, after.map(Math.min(end, size), 1));
  });
  return Number.isFinite(from) ? { from, to: Math.max(from, to) } : null;
}

function mapPages(pages: readonly PageMark[], mapping: Mapping): PageMark[] {
  return pages.map((p) => ({ ...p, pos: mapping.map(p.pos, -1) }));
}

function apply(tr: Transaction, value: PageLayoutState, newState: EditorState): PageLayoutState {
  let next = value;
  if (tr.docChanged && value.geometry) {
    const touched = touchedRange(tr);
    const mapped =
      value.todo && pending(value)
        ? { from: tr.mapping.map(value.todo.from, -1), to: tr.mapping.map(value.todo.to, 1) }
        : null;
    const todo =
      touched && mapped
        ? { from: Math.min(touched.from, mapped.from), to: Math.max(touched.to, mapped.to) }
        : (touched ?? mapped);
    next = {
      geometry: value.geometry,
      pages: mapPages(value.pages, tr.mapping),
      decorations: value.decorations.map(tr.mapping, tr.doc),
      todo,
      follow: value.follow || tr.scrolledIntoView || Boolean(tr.getMeta(PAGE_BREAK_INSERTED)),
    };
  }
  const meta = tr.getMeta(pageLayoutKey) as PageLayoutMeta | undefined;
  if (!meta) return next;
  const everything = { from: 0, to: newState.doc.content.size };
  if ("geometry" in meta) {
    const geometry = meta.geometry;
    if (!geometry) return NONE;
    // Another page or zoom: laid out again, the gaps drawn now kept until the new ones replace them.
    return { ...next, geometry, todo: everything };
  }
  if ("relayout" in meta) return next.geometry ? { ...next, todo: everything } : next;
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
  cell.style.cssText = `height:${height}px;padding:0;border:0;background:none`;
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

/* ───────────────────────────── measuring ───────────────────────────── */

interface Line {
  /** Drawn, from the text's top. */
  top: number;
  bottom: number;
}

interface Measured extends PageBlock {
  entry: Entry;
  el: HTMLElement;
  lineBoxes?: Line[];
}

/** Lines of a text block, as drawn (its gaps hidden while it's measured). */
function linesOf(el: HTMLElement, y: (v: number) => number): Line[] {
  const range = document.createRange();
  range.selectNodeContents(el);
  const rects = [...range.getClientRects()]
    .map((r) => ({ top: y(r.top), bottom: y(r.bottom) }))
    .filter((r) => r.bottom - r.top > 0.5)
    .sort((a, b) => a.top - b.top);
  const lines: Line[] = [];
  for (const r of rects) {
    const line = lines[lines.length - 1];
    // Boxes on one line overlap by most of the shorter one; lines never do.
    if (line && r.top < line.bottom - Math.min(r.bottom - r.top, line.bottom - line.top) / 2) {
      line.top = Math.min(line.top, r.top);
      line.bottom = Math.max(line.bottom, r.bottom);
    } else lines.push({ ...r });
  }
  return lines;
}

/** The first position of the line drawn below `threshold` in a text block (y as drawn). */
function lineStart(
  view: EditorView,
  entry: Entry,
  threshold: number,
  y: (v: number) => number,
): number {
  let lo = entry.pos + 1;
  let hi = entry.pos + entry.node.nodeSize - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const c = view.coordsAtPos(mid, 1);
    if (y((c.top + c.bottom) / 2) >= threshold) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Which line of a text block starts at `pos` (it's drawn there): -1 if none does. */
function lineIndexAt(
  view: EditorView,
  blockPos: number,
  pos: number,
  y: (v: number) => number,
): number {
  const el = view.nodeDOM(blockPos);
  if (!(el instanceof HTMLElement)) return -1;
  const c = view.coordsAtPos(pos, 1);
  const mid = y((c.top + c.bottom) / 2);
  return linesOf(el, y).findIndex((line) => mid >= line.top - 0.5 && mid <= line.bottom + 0.5);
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
  pages: PageMark[];
  decorations: DecorationSet;
  todo: Todo | null;
}

/**
 * One turn of layout: from the page before the change, measuring as it goes, until two pages start
 * where they did, the time is up, or the document ends. Read-only on the page: what it returns is
 * dispatched.
 */
export function layOut(
  view: EditorView,
  layout: PageLayoutState,
  until: () => boolean,
): LaidOut | null {
  const { doc } = view.state;
  const geometry = layout.geometry;
  const todo = layout.todo;
  if (!geometry || !todo) return null;
  const old = layout.pages;
  const first = old.length === 0;

  const scale = geometry.scale > 0 ? geometry.scale : 1;
  const rootTop = view.dom.getBoundingClientRect().top;
  const y = (v: number) => (v - rootTop) / scale;

  // The page to start from: the one before the change's page. Its start, and the text above it, are as
  // they were: a block's top, or a line or a table row inside one, from which paginate goes on.
  let r = 0;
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
      if (page.kind === "block") {
        startPos = page.pos;
        break;
      }
      const $page = doc.resolve(page.pos);
      if (page.kind === "within" || $page.depth === 0) continue;
      const blockPos = $page.before();
      const at =
        page.kind === "row"
          ? rowIndexAt($page.parent, blockPos, page.pos)
          : $page.parent.isTextblock
            ? lineIndexAt(view, blockPos, page.pos, y)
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
    .filter((d) => typeof (d.spec as Partial<GapSpec>).pageGap === "number")
    .sort((a, b) => a.from - b.from);
  let next = 0;
  let removed = 0;
  let origin = 0;
  let flowBottom = 0;
  const measured: Measured[] = [];
  /*
   * A page's start inside a text block, drawn before the change, may no longer be at a line's start:
   * it would break the line it's in short, and the layout would keep it there. So a text block's gaps
   * are hidden while it's measured, its lines wrapping as they do with no page start in them, and put
   * back before this turn ends, before the frame paints (ProseMirror ignores a widget's own changes).
   */
  const hidden: HTMLElement[] = [];

  const measure = (i: number): Measured | undefined => {
    if (measured[i]) return measured[i];
    for (let k = measured.length; k <= i; k++) {
      const entry = pull(k);
      if (!entry) return undefined;
      const el = view.nodeDOM(entry.pos) as HTMLElement | null;
      if (!el || !(el instanceof HTMLElement)) return undefined;
      if (entry.node.isTextblock)
        for (const gap of el.querySelectorAll<HTMLElement>(`[${GAP}]`)) {
          gap.style.display = "none";
          hidden.push(gap);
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
      let height = drawnHeight;
      const block: Measured = { entry, el, height };
      if (isTable(entry.node)) {
        const rows = measureRows(el, entry.node, y);
        if (rows) {
          height = drawnHeight - rows.drawnGaps;
          block.rows = { heights: rows.heights, headerRows: headerRowsOf(entry.node) };
        }
      } else if (entry.node.type.name === "paragraph") {
        block.lines = () => {
          const boxes = linesOf(el, y);
          block.lineBoxes = boxes;
          return lineBottoms(boxes, top, drawnHeight);
        };
      }
      block.height = Math.max(0, height);
      block.space = k === 0 ? 0 : Math.max(0, flowTop - flowBottom);
      block.keepWithNext = entry.node.type.name === "heading";
      block.breakBefore = entry.breakBefore;
      flowBottom = flowTop + block.height;
      removed += drawnHeight - block.height;
      measured[k] = block;
    }
    return measured[i];
  };

  // A new page as a mark in the document.
  const markOf = (page: LaidOutPage): PageMark | null => {
    const { start: at, gap } = page;
    const block = measure(at.block);
    if (!block) return null;
    const { entry } = block;
    if (at.within)
      return { pos: at.row !== undefined ? rowPos(entry, at.row) : entry.pos, kind: "within", gap };
    if (at.row !== undefined) return { pos: rowPos(entry, at.row), kind: "row", gap };
    if (at.line !== undefined) {
      const boxes = block.lineBoxes;
      const above = boxes?.[at.line - 1];
      const below = boxes?.[at.line];
      if (!above || !below) return { pos: entry.pos, kind: "block", gap };
      const threshold = (above.bottom + below.top) / 2;
      return { pos: lineStart(view, entry, threshold, y), kind: "line", gap };
    }
    return { pos: entry.pos, kind: "block", gap };
  };

  const marks: PageMark[] = [];
  let matched = -1;
  let stop: { match: number } | { budget: true } | null = null;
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
          if (old[k]!.kind === mark.kind) return k;
        return -1;
      }
    }
    return -1;
  };

  try {
    paginate((i) => measure(i), geometry.textHeight, {
      gap: geometry.gap,
      ...(from ? { from } : {}),
      until: (page, index) => {
        if (index === 0) return false;
        const mark = markOf(page) ?? { pos: doc.content.size, kind: "block" as const, gap: 0 };
        marks.push(mark);
        if (mark.pos > todo.to) {
          const j = findOld(mark);
          if (j > 0 && matched >= 0 && matched === j - 1) {
            stop = { match: j };
            return true;
          }
          matched = j;
        } else matched = -1;
        // A turn out of time stops once it has laid out a page past where the last one stopped.
        if ((first && index >= FIRST_PAGES) || (until() && mark.pos > todo.from)) {
          stop = { budget: true };
          return true;
        }
        return false;
      },
    });
  } finally {
    for (const gap of hidden) gap.style.display = "";
  }

  // What changes: the new pages, and the gaps of the old ones they replace.
  const head = first ? [{ pos: start.pos, kind: "block" as const, gap: 0 }] : old.slice(0, r + 1);
  const ended = stop as { match: number } | { budget: true } | null;
  let fresh: PageMark[];
  let pages: PageMark[];
  let bound: number;
  let nextTodo: Todo | null = null;
  if (ended && "match" in ended) {
    // The last new page is the old page `match`: from there on the old layout stands.
    fresh = marks.slice(0, -1);
    pages = [...head, ...fresh, ...old.slice(ended.match)];
    bound = anchorAt(doc, old[ended.match]!.pos);
  } else if (ended) {
    fresh = marks;
    const last = marks[marks.length - 1]!;
    pages = [...head, ...fresh, ...old.slice(r + 1).filter((p) => p.pos > last.pos)];
    bound = (last.kind === "block" ? anchorAt(doc, last.pos) : last.pos) + 1;
    nextTodo = { from: last.pos, to: Math.max(todo.to, last.pos) };
  } else {
    fresh = marks;
    pages = [...head, ...fresh];
    bound = doc.content.size + 1;
  }
  const doomed = layout.decorations
    .find(startPos + 1, bound)
    .filter((d) => d.from > startPos && d.from < bound);
  // A gap drawn again where it was, as tall, stays as it is: the page's DOM changes only where a page moved.
  const added = new Map<string, Decoration>();
  for (const mark of fresh)
    for (const deco of gapsFor(view, mark, measured, entries)) added.set(sameGap(deco), deco);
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

function samePages(a: readonly PageMark[], b: readonly PageMark[]): boolean {
  return (
    a.length === b.length &&
    a.every((p, i) => p.pos === b[i]!.pos && p.kind === b[i]!.kind && p.gap === b[i]!.gap)
  );
}

/** A gap widget's place and key: two with the same draw the same. */
const sameGap = (deco: Decoration) => `${deco.from} ${(deco.spec as { key?: string }).key}`;

/** Each line's bottom from the block's top, as paginate reads them: halfway to the next line's top. */
function lineBottoms(boxes: Line[], blockTop: number, height: number): number[] | undefined {
  if (boxes.length === 0) return undefined;
  const bottoms: number[] = [];
  for (let j = 0; j < boxes.length; j++) {
    const b = j < boxes.length - 1 ? (boxes[j]!.bottom + boxes[j + 1]!.top) / 2 - blockTop : height;
    bottoms.push(Math.min(height, Math.max(bottoms[j - 1] ?? 0, b)));
  }
  return bottoms;
}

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

/** The widgets that draw a new page's gap. */
function gapsFor(
  view: EditorView,
  mark: PageMark,
  measured: Measured[],
  entries: Entry[],
): Decoration[] {
  if (mark.kind === "within" || mark.gap <= 0) return [];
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
    if (!this.view.isDestroyed)
      this.view.dispatch(this.view.state.tr.setMeta(pageLayoutKey, { relayout: true }));
  };

  constructor(private view: EditorView) {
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
    if (!layout?.geometry || !layout.todo || !pending(layout)) return;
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
      pages: [...layout.pages],
      decorations: layout.decorations,
      todo: null,
    };
    this.continuing = laidOut.todo !== null;
    // Every page where it was: nothing to dispatch.
    if (
      laidOut.todo === null &&
      laidOut.decorations === layout.decorations &&
      samePages(laidOut.pages, layout.pages)
    ) {
      settled.add(layout.todo);
      this.mark("done");
      return;
    }
    view.dispatch(view.state.tr.setMeta(pageLayoutKey, { laidOut }).setMeta("addToHistory", false));
    if (layout.follow) this.follow();
  }

  /**
   * The caret back in view when the pages moved under it, inside the document's own scroller only
   * (ProseMirror's scrollIntoView moves every scrolling ancestor, the shell's frame included).
   */
  private follow() {
    const { view } = this;
    if (view.isDestroyed) return;
    const head = view.state.selection.head;
    const caret = view.coordsAtPos(head);
    const desk = view.dom.closest<HTMLElement>("[data-doc-desk]")?.getBoundingClientRect();
    if (caret.top >= (desk?.top ?? 0) && caret.bottom <= (desk?.bottom ?? window.innerHeight))
      return;
    const { node } = view.domAtPos(head);
    const el = node instanceof HTMLElement ? node : node.parentElement;
    if (el && el !== view.dom && view.dom.contains(el)) scrollWithin(el, { block: "nearest" });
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
        view: (view) => new PageLayoutView(view),
      }),
    ];
  },
});
