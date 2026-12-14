import type { ChainedCommands, Command, Editor } from "@tiptap/core";
import { Table, TableKit } from "@tiptap/extension-table";
import {
  CellSelection,
  columnResizing,
  columnResizingPluginKey,
  isInTable,
  rowIsHeader,
  selectedRect,
  tableNodeTypes,
} from "@tiptap/pm/tables";

/*
 * Tables (Task 15): Tiptap's MIT table extension. Insert > Table puts one in from the grid picker
 * (table-picker.tsx); Format > Table adds and deletes rows and columns, merges and unmerges cells and
 * makes the first row a header row (`tableHeader` cells). Tab and Shift+Tab move between cells, and
 * Tab in the last cell adds a row. Columns are resized by dragging a border. A table fits the text
 * width (doc-body.tsx), and one pasted from Google Docs or Word stays a table.
 *
 * Tiptap's table adds column resizing only to an editor that's editable when it's made, and the
 * document's editor is made read-only until the lease answers (doc-body.tsx). So resizing is always
 * there; prosemirror-tables itself ignores the mouse while the text can't be edited.
 *
 * A table is drawn from its schema (a table, its column widths, its rows), not by Tiptap's node view,
 * which wraps each table in a box that scrolls sideways: a long agreement's sixty schedules were sixty
 * scrolling boxes, and every key typed anywhere in it paid for them.
 */

const DocTable = Table.extend({
  addProseMirrorPlugins() {
    const plugins = this.parent?.() ?? [];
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

/** The table nodes: Tiptap's table kit, its table resizable from the start. */
export const Tables = [
  TableKit.configure({ table: false }),
  DocTable.configure({ resizable: true, View: null }),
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
