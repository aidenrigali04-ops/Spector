// @vitest-environment jsdom
import { Editor, type JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { columnResizingPluginKey } from "@tiptap/pm/tables";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it } from "vitest";
import { DocumentAttributes } from "./extensions/document";
import { Tables } from "./extensions/table";
import { afterDrag, drawnWidths, fitWidths, setWidths } from "./extensions/table-fit";
import { SuggestionMarks } from "./extensions/suggestions";

/*
 * A table never runs wider than the text (table-fit.ts), as in Google Docs: a border dragged between
 * two columns moves width from one to the other, the right edge stops at the text's edge, and a table
 * something else made too wide is scaled down to fit. One undo takes a drag back whole.
 */

const MIN = 25;
const TEXT = 600;

describe("the widths", () => {
  it("are drawn as set, the rest sharing what's left; all set, each is its share of the text", () => {
    expect(drawnWidths([null, null, null], TEXT, MIN)).toEqual([200, 200, 200]);
    expect(drawnWidths([300, null, null], TEXT, MIN)).toEqual([300, 150, 150]);
    expect(drawnWidths([580, null], TEXT, MIN)).toEqual([580, 25]);
    expect(drawnWidths([100, 200], TEXT, MIN)).toEqual([200, 400]);
    // Set for a wider text, before the margins changed.
    expect(drawnWidths([300, 900], TEXT, MIN)).toEqual([150, 450]);
  });

  it("after a drag between two columns, the next one gives or takes the difference", () => {
    expect(afterDrag([200, 200, 200], 0, 280, TEXT, MIN)).toEqual([280, 120, 200]);
    expect(afterDrag([200, 200, 200], 1, 150, TEXT, MIN)).toEqual([200, 150, 250]);
    // Neither column narrower than the narrowest.
    expect(afterDrag([200, 200, 200], 0, 900, TEXT, MIN)).toEqual([375, 25, 200]);
    expect(afterDrag([200, 200, 200], 0, 3, TEXT, MIN)).toEqual([25, 375, 200]);
  });

  it("after a drag of the right edge, stop at the text's edge", () => {
    expect(afterDrag([200, 200, 200], 2, 500, TEXT, MIN)).toEqual([200, 200, 200]);
    expect(afterDrag([200, 200, 100], 2, 500, TEXT, MIN)).toEqual([200, 200, 200]);
    expect(afterDrag([200, 200, 200], 2, 120, TEXT, MIN)).toEqual([200, 200, 120]);
  });

  it("too wide for the text are scaled down to fit, leaving room for the shared columns", () => {
    expect(fitWidths([400, 400], TEXT, MIN)).toEqual([300, 300]);
    expect(fitWidths([300, 300, null], TEXT, MIN)).toEqual([287, 287, null]);
    expect(fitWidths([300, 300], TEXT, MIN)).toBeNull();
    expect(fitWidths([null, null], TEXT, MIN)).toBeNull();
  });
});

let editor: Editor | null = null;
function open(content: JSONContent): Editor {
  editor = new Editor({
    extensions: [StarterKit, DocumentAttributes, ...Tables, ...SuggestionMarks],
    content,
  });
  // jsdom lays nothing out: the text is 600px wide.
  Object.defineProperty(editor.view.dom, "clientWidth", { value: TEXT, configurable: true });
  return editor;
}
afterEach(() => {
  editor?.destroy();
  editor = null;
});

const p = (text: string): JSONContent => ({ type: "paragraph", content: [{ type: "text", text }] });
const cell = (text: string, colwidth: number[] | null = null): JSONContent => ({
  type: "tableCell",
  attrs: { colwidth },
  content: [p(text)],
});
const THREE: JSONContent = {
  type: "doc",
  content: [
    {
      type: "table",
      content: [
        { type: "tableRow", content: [cell("A1"), cell("B1"), cell("C1")] },
        { type: "tableRow", content: [cell("A2"), cell("B2"), cell("C2")] },
      ],
    },
  ],
};

const tableOf = (e: Editor) => e.state.doc.firstChild!;
const widths = (e: Editor) => setWidths(tableOf(e));
/** The position of the cell holding this text. */
function cellPos(e: Editor, text: string): number {
  let found = -1;
  e.state.doc.descendants((node, pos) => {
    if (found < 0 && node.type.name === "tableCell" && node.textContent === text) found = pos;
    return found < 0;
  });
  return found;
}

/**
 * A drag of the right border of the cell holding `text` to `to` px, as prosemirror-tables does it:
 * the handle, the drag, then on letting go the column's width on its cells, and the drag's end.
 */
function drag(e: Editor, text: string, to: number) {
  const handle = cellPos(e, text);
  e.view.dispatch(e.state.tr.setMeta(columnResizingPluginKey, { setHandle: handle }));
  e.view.dispatch(
    e.state.tr.setMeta(columnResizingPluginKey, { setDragging: { startX: 0, startWidth: 200 } }),
  );
  const tr = e.state.tr;
  const $cell = e.state.doc.resolve(handle);
  const table = $cell.node(-1);
  const start = $cell.start(-1);
  const column = [...tableOf(e).child(0).content.content].findIndex((c) => c.textContent === text);
  table.forEach((row, rowOffset) => {
    let col = 0;
    row.forEach((c, offset) => {
      if (col === column)
        tr.setNodeMarkup(start + rowOffset + 1 + offset, null, { ...c.attrs, colwidth: [to] });
      col += c.attrs.colspan as number;
    });
  });
  e.view.dispatch(tr);
  e.view.dispatch(e.state.tr.setMeta(columnResizingPluginKey, { setDragging: null }));
}

describe("a table in the editor", () => {
  it("takes a dragged border's width from the next column, and one undo takes it all back", () => {
    const e = open(THREE);
    drag(e, "A1", 280);
    expect(widths(e)).toEqual([280, 120, 200]);
    // Every row the same.
    expect([0, 1].map((r) => tableOf(e).child(r).child(1).attrs.colwidth as number[])).toEqual([
      [120],
      [120],
    ]);
    e.commands.undo();
    expect(widths(e)).toEqual([null, null, null]);
  });

  it("stops the right edge at the text's edge", () => {
    const e = open(THREE);
    drag(e, "C1", 900);
    expect(widths(e)).toEqual([200, 200, 200]);
    drag(e, "B1", 260);
    drag(e, "C1", 900);
    expect(widths(e)).toEqual([200, 260, 140]);
  });

  it("fits a table a new column would push past the text", () => {
    const e = open(THREE);
    drag(e, "A1", 280);
    e.view.dispatch(
      e.state.tr.setSelection(TextSelection.create(e.state.doc, cellPos(e, "C1") + 2)),
    );
    e.commands.addColumnAfter();
    const after = widths(e);
    expect(after).toHaveLength(4);
    expect(after[3]).toBeNull();
    expect((after[0] ?? 0) + (after[1] ?? 0) + (after[2] ?? 0) + MIN).toBeLessThanOrEqual(TEXT);
  });

  it("leaves a table with no set widths, and text typed in it, alone", () => {
    const e = open(THREE);
    e.view.dispatch(
      e.state.tr.setSelection(TextSelection.create(e.state.doc, cellPos(e, "B2") + 4)),
    );
    e.commands.insertContent("!");
    expect(widths(e)).toEqual([null, null, null]);
    expect(tableOf(e).child(1).child(1).textContent).toBe("B2!");
  });
});
