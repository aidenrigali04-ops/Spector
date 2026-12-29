import type { ChainedCommands, Command, Editor } from "@tiptap/core";
import { Table, TableKit } from "@tiptap/extension-table";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import {
  CellSelection,
  columnResizing,
  columnResizingPluginKey,
  isInTable,
  rowIsHeader,
  selectedRect,
  tableNodeTypes,
  updateColumnsOnResize,
} from "@tiptap/pm/tables";
import type { NodeView, ViewMutationRecord } from "@tiptap/pm/view";
import { holdsSuggestions } from "./suggestions";
import { setWidths, tableFit } from "./table-fit";

/*
 * Tables (Task 15): Tiptap's MIT table extension. Insert > Table puts one in from the grid picker
 * (table-picker.tsx); Format > Table adds and deletes rows and columns, merges and unmerges cells and
 * makes the first row a header row (`tableHeader` cells). Tab and Shift+Tab move between cells, and
 * Tab in the last cell adds a row. Columns are resized by dragging a border. A table fits the text
 * width (doc-body.tsx), and a drag never takes it past the text's edge (table-fit.ts). One pasted from
 * Google Docs or Word stays a table.
 *
 * Tiptap's table adds column resizing only to an editor that's editable when it's made, and the
 * document's editor is made read-only until the lease answers (doc-body.tsx). So resizing is always
 * there; prosemirror-tables itself ignores the mouse while the text can't be edited.
 *
 * A table is drawn by DocTableView: the table itself, not Tiptap's node view, which wraps each table
 * in a box that scrolls sideways (a long agreement's sixty schedules were sixty scrolling boxes, and
 * every key typed anywhere in it paid for them).
 */

/**
 * A table as the page draws it: the `<table>` itself, with no box around it, its `<colgroup>` drawn
 * again whenever the table changes (a column added or deleted, a width dragged or undone). With every
 * width set, each column is drawn as its share of the text's width, whatever the margins are now. The editor
 * asks a table to update only when that table changed, so text typed elsewhere costs it nothing.
 */
export class DocTableView implements NodeView {
  dom: HTMLTableElement;
  contentDOM: HTMLTableSectionElement;
  private readonly colgroup: HTMLTableColElement;

  constructor(
    private node: ProseMirrorNode,
    private readonly cellMinWidth: number,
  ) {
    this.dom = document.createElement("table");
    this.colgroup = this.dom.appendChild(document.createElement("colgroup"));
    this.draw();
    this.contentDOM = this.dom.appendChild(document.createElement("tbody"));
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.draw();
    return true;
  }

  private draw() {
    updateColumnsOnResize(this.node, this.colgroup, this.dom, this.cellMinWidth);
    const widths = setWidths(this.node);
    const all = widths.reduce<number>((sum, w) => sum + (w ?? NaN), 0);
    if (!(all > 0)) return;
    [...this.colgroup.children].forEach((col, i) => {
      (col as HTMLElement).style.width = `${((100 * widths[i]!) / all).toFixed(3)}%`;
    });
  }

  /** The widths written here, and by a drag as it goes, aren't the text changing. */
  ignoreMutation(record: ViewMutationRecord): boolean {
    if (record.type === "selection") return false;
    const target = record.target as Node;
    return (record.type === "attributes" && target === this.dom) || this.colgroup.contains(target);
  }
}

const DocTable = Table.extend({
  ...holdsSuggestions,
  addProseMirrorPlugins() {
    const plugins = [...(this.parent?.() ?? []), tableFit(this.options.cellMinWidth)];
    if (!this.options.resizable || plugins.some((p) => p.spec.key === columnResizingPluginKey))
      return plugins;
    return [
      columnResizing({
        handleWidth: this.options.handleWidth,
        cellMinWidth: this.options.cellMinWidth,
        defaultCellMinWidth: this.options.cellMinWidth,
        View: null,
        lastColumnResizable: this.options.lastColumnResizable,
      }),
      ...plugins,
    ];
  },
});

/** Rows and cells may hold a suggested row, cell or paragraph (extensions/suggestions.ts). */
const CELLS = new Set(["tableRow", "tableCell", "tableHeader"]);

/** The table nodes: Tiptap's table kit, its table resizable from the start. */
export const Tables = [
  TableKit.configure({ table: false }).extend({
    addExtensions() {
      return (this.parent?.() ?? []).map((e) => (CELLS.has(e.name) ? e.extend(holdsSuggestions) : e));
    },
  }),
  DocTable.configure({ resizable: true, View: DocTableView }),
];

/** Whether the selection is in a table. */
export const inTable = (editor: Editor) => isInTable(editor.state);

/** Whether the first row of the selection's table is a header row. */
export function hasHeaderRow(editor: Editor): boolean {
  const { state } = editor;
  if (!isInTable(state)) return false;
  const rect = selectedRect(state);
  return rowIsHeader(rect.map, rect.table, 0);
}

/**
 * Format > Table > Header row: the table's first row becomes header cells, or plain cells again,
 * wherever the caret is in the table. (prosemirror-tables' own toggle works on the caret's row.)
 */
export const toggleHeaderRow =
  (): Command =>
  ({ tr, state, dispatch }) => {
    if (!isInTable(state)) return false;
    if (!dispatch) return true;
    const rect = selectedRect(state);
    const types = tableNodeTypes(state.schema);
    const type = rowIsHeader(rect.map, rect.table, 0) ? types.cell : types.header_cell;
    for (const at of rect.map.cellsInRect({ top: 0, left: 0, bottom: 1, right: rect.map.width })) {
      const pos = rect.tableStart + at;
      const cell = tr.doc.nodeAt(pos);
      if (cell && cell.type !== type) tr.setNodeMarkup(pos, type, cell.attrs, cell.marks);
    }
    return true;
  };

/** Whether several cells are selected (Merge cells). */
export const selectsCells = (editor: Editor) =>
  editor.state.selection instanceof CellSelection && editor.state.selection.ranges.length > 1;

/** A Format > Table command: runs on the selection's table, and asks the same of `can()`. */
export function tableCommand(act: (chain: ChainedCommands) => ChainedCommands): {
  run: (editor: Editor) => boolean;
  isEnabled: (editor: Editor) => boolean;
} {
  return {
    run: (editor) => inTable(editor) && act(editor.chain()).run(),
    isEnabled: (editor) => inTable(editor) && act(editor.can().chain()).run(),
  };
}
