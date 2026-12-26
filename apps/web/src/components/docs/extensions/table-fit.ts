import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { TableMap, columnResizingPluginKey } from "@tiptap/pm/tables";
import type { EditorView } from "@tiptap/pm/view";

/*
 * A table never runs wider than the text, as in Google Docs. Dragging the border between two columns
 * moves width from one to the other; dragging the table's right edge stops at the text's edge. Each
 * column then has its width set, so the table keeps its shape. A table that something else (a column
 * added, a table pasted) makes wider than the text has its set widths scaled down to fit. A table whose
 * columns are all set is drawn the width of the text, each column its share of it (extensions/table.ts),
 * so it follows the margins and the page size without changing.
 *
 * Only a drag's own transaction and the tables a transaction touched are looked at, and the text's
 * width is read from the page only for a table that has set widths: typing costs nothing here.
 */

const fitKey = new PluginKey("spector:docs:table-fit");

/** Each column's set width in a table, from its first row; null where the table shares the width out. */
export function setWidths(table: ProseMirrorNode, map = TableMap.get(table)): (number | null)[] {
  return Array.from({ length: map.width }, (_, col) => {
    const at = map.map[col]!;
    const cell = table.nodeAt(at);
    const width = (cell?.attrs.colwidth as (number | null)[] | null)?.[col - map.colCount(at)];
    return typeof width === "number" && width > 0 ? width : null;
  });
}

const total = (widths: number[]) => widths.reduce((a, b) => a + b, 0);

/**
 * The widths the page draws a table's columns at, in a text `width` px wide: set widths as set, the
 * rest sharing what's left (at least `min` each); with every width set, each column has its share of the
 * text's.
 */
export function drawnWidths(widths: (number | null)[], width: number, min: number): number[] {
  const set = widths.filter((w): w is number => w !== null);
  const shared = widths.length - set.length;
  if (shared > 0) {
    const each = Math.max(min, (width - total(set)) / shared);
    return widths.map((w) => w ?? each);
  }
  const sum = total(set);
  return sum > 0 && width > 0 ? set.map((w) => (w * width) / sum) : set;
}

/** Whole pixels, no more in all than `width` (the widest column gives back what rounding added). */
function whole(widths: number[], width: number): number[] {
  const out = widths.map((w) => Math.round(w));
  const over = total(out) - Math.max(width, 0);
  if (over > 0) {
    const widest = out.indexOf(Math.max(...out));
    out[widest] = out[widest]! - over;
  }
  return out;
}

/**
 * The columns after column `col`'s right border is dragged to make it `to` px wide, from `drawn`:
 * the next column gives or takes the difference (neither narrower than `min`); the last column's
 * border stops at the text's edge.
 */
export function afterDrag(
  drawn: number[],
  col: number,
  to: number,
  width: number,
  min: number,
): number[] {
  const next = [...drawn];
  const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), Math.max(lo, hi));
  if (col < next.length - 1) {
    const pair = next[col]! + next[col + 1]!;
    next[col] = clamp(to, min, pair - min);
    next[col + 1] = pair - next[col]!;
  } else {
    next[col] = clamp(to, min, width - (total(next) - next[col]!));
  }
  return whole(next, width);
}

/** Set widths scaled down so the table fits a text `width` px wide; null when it already does. */
export function fitWidths(
  widths: (number | null)[],
  width: number,
  min: number,
): (number | null)[] | null {
  const set = widths.filter((w): w is number => w !== null);
  const room = width - (widths.length - set.length) * min;
  const sum = total(set);
  if (!set.length || sum <= room) return null;
  const k = Math.max(room, set.length * min) / sum;
  return widths.map((w) => (w === null ? null : Math.max(min, Math.floor(w * k))));
}

/** Writes `widths` on every cell of the table at `pos`. */
function setTableWidths(tr: Transaction, pos: number, widths: (number | null)[]): void {
  const table = tr.doc.nodeAt(pos);
  if (!table) return;
  const map = TableMap.get(table);
  const start = pos + 1;
  for (const at of new Set(map.map)) {
    const cell = table.nodeAt(at)!;
    const from = map.colCount(at);
    const colspan = cell.attrs.colspan as number;
    const colwidth = widths.slice(from, from + colspan).map((w) => w ?? 0);
    const before = (cell.attrs.colwidth as number[] | null) ?? [];
    if (colwidth.every((w, i) => (before[i] ?? 0) === w)) continue;
    tr.setNodeMarkup(start + at, null, {
      ...cell.attrs,
      colwidth: colwidth.some((w) => w > 0) ? colwidth : null,
    });
  }
}

/** The tables a set of transactions changed something in: where they start in the last document. */
function touchedTables(transactions: readonly Transaction[], doc: ProseMirrorNode): number[] {
  let ranges: [number, number][] = [];
  for (const tr of transactions) {
    if (!tr.docChanged) continue;
    ranges = ranges.map(([from, to]) => [tr.mapping.map(from, -1), tr.mapping.map(to, 1)]);
    tr.mapping.maps.forEach((step, i) => {
      const rest = tr.mapping.slice(i + 1);
      step.forEach((_a, _b, from, to) => ranges.push([rest.map(from, -1), rest.map(to, 1)]));
    });
  }
  const tables = new Set<number>();
  const size = doc.content.size;
  for (const [a, b] of ranges) {
    const from = Math.max(0, Math.min(a, size));
    const to = Math.max(from, Math.min(b, size));
    const $from = doc.resolve(from);
    for (let d = $from.depth; d > 0; d--) {
      if ($from.node(d).type.spec.tableRole === "table") {
        tables.add($from.before(d));
        break;
      }
    }
    doc.nodesBetween(from, to, (node, pos) => {
      if (node.type.spec.tableRole !== "table") return true;
      tables.add(pos);
      return false;
    });
  }
  return [...tables];
}

/** The table a cell position is in: where it starts, and the column whose right border the cell has. */
function tableOfHandle(doc: ProseMirrorNode, handle: number) {
  const $cell = doc.resolve(handle);
  const cell = $cell.nodeAfter;
  if (!cell || $cell.depth < 2) return null;
  const table = $cell.node(-1);
  if (table.type.spec.tableRole !== "table") return null;
  const map = TableMap.get(table);
  const col = map.colCount($cell.pos - $cell.start(-1)) + (cell.attrs.colspan as number) - 1;
  return { pos: $cell.before(-1), table, map, col };
}

/** How much larger the page is drawn than it's laid out: the pointer moves in the one, widths are in the other. */
const scaleOf = (dom: HTMLElement) =>
  dom.offsetWidth > 0 ? dom.getBoundingClientRect().width / dom.offsetWidth || 1 : 1;

/**
 * While a border is dragged, the columns on both sides of it are drawn as they'll be once it's let go:
 * prosemirror-tables draws only the one, and the others would jump. Returns what ends it.
 */
function followDrag(view: EditorView, min: number): () => void {
  const resize = columnResizingPluginKey.getState(view.state);
  const at = resize?.dragging ? tableOfHandle(view.state.doc, resize.activeHandle) : null;
  const table = at ? view.nodeDOM(at.pos) : null;
  const width = view.dom.clientWidth;
  if (!at || !resize?.dragging || !(table instanceof HTMLElement) || width <= 0) return () => {};
  const { startX } = resize.dragging;
  const cols = [...table.querySelectorAll<HTMLElement>(":scope > colgroup > col")];
  const as = cols.map((col) => col.style.width);
  const drawn = drawnWidths(setWidths(at.table, at.map), width, min);
  const scale = scaleOf(view.dom);
  const show = (x: number) =>
    afterDrag(drawn, at.col, drawn[at.col]! + (x - startX) / scale, width, min).forEach((w, i) => {
      if (cols[i]) cols[i].style.width = `${w}px`;
    });
  const move = (event: MouseEvent) => show(event.clientX);
  const win = view.dom.ownerDocument.defaultView ?? window;
  let ended = false;
  // Once prosemirror-tables has added its own, so that this one draws last.
  queueMicrotask(() => {
    if (ended) return;
    show(startX);
    win.addEventListener("mousemove", move);
  });
  return () => {
    ended = true;
    win.removeEventListener("mousemove", move);
    // Let go where it was: nothing changed, and nothing else draws the table again.
    if (view.isDestroyed || view.state.doc.nodeAt(at.pos) !== at.table) return;
    cols.forEach((col, i) => (col.style.width = as[i]!));
  };
}

/** The plugin: `min` is a column's narrowest, in px. */
export function tableFit(min: number): Plugin {
  let view: EditorView | null = null;
  return new Plugin({
    key: fitKey,
    view(editorView) {
      view = editorView;
      let endDrag: (() => void) | null = null;
      return {
        update: (_view, before) => {
          const was = Boolean(columnResizingPluginKey.getState(before)?.dragging);
          const is = Boolean(columnResizingPluginKey.getState(editorView.state)?.dragging);
          if (was === is) return;
          endDrag?.();
          endDrag = is ? followDrag(editorView, min) : null;
        },
        destroy: () => {
          endDrag?.();
          view = null;
        },
      };
    },
    appendTransaction(transactions, oldState: EditorState, newState: EditorState) {
      // Its own fix comes back through here: nothing more to do for it.
      if (!transactions.some((t) => t.docChanged && !t.getMeta(fitKey))) return null;
      let width: number | null = null;
      const textWidth = () => (width ??= view?.dom.clientWidth ?? 0);
      const tr = newState.tr;
      const fitted = new Set<number>();

      // A border let go: the width the drag set is taken from, or given to, the next column.
      const resize = columnResizingPluginKey.getState(oldState);
      if (resize?.dragging && resize.activeHandle > -1 && textWidth() > 0) {
        const handle = transactions.reduce((pos, t) => t.mapping.map(pos), resize.activeHandle);
        const before = tableOfHandle(oldState.doc, resize.activeHandle);
        const after = tableOfHandle(newState.doc, handle);
        if (before && after && before.map.width === after.map.width) {
          const drawn = drawnWidths(setWidths(before.table, before.map), textWidth(), min);
          // As far as the pointer went, from the width the column was drawn at.
          const { startWidth } = resize.dragging;
          const moved = (setWidths(after.table, after.map)[after.col] ?? startWidth) - startWidth;
          const to = drawn[after.col]! + moved / (view ? scaleOf(view.dom) : 1);
          setTableWidths(tr, after.pos, afterDrag(drawn, after.col, to, textWidth(), min));
          fitted.add(after.pos);
        }
      }

      // Any other table made wider than the text.
      for (const pos of touchedTables(transactions, newState.doc)) {
        if (fitted.has(pos)) continue;
        const table = newState.doc.nodeAt(pos);
        if (!table) continue;
        const widths = setWidths(table);
        if (widths.every((w) => w === null) || textWidth() <= 0) continue;
        const fit = fitWidths(widths, textWidth(), min);
        if (fit) setTableWidths(tr, pos, fit);
      }
      return tr.docChanged ? tr.setMeta(fitKey, true) : null;
    },
  });
}
