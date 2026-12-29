// @vitest-environment jsdom
import { bodyText, countWords, findMatches, type DocJSON } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { disabledReason, isActive, isEnabled, runCommand, type DocUi } from "./commands";
import { DocumentAttributes } from "./extensions/document";
import { NamedStyle } from "./extensions/named-style";
import { NumberedList, Numbering, labelsOf } from "./extensions/numbering";
import { Tables } from "./extensions/table";
import { textIndex, toDocRange } from "./text-index";
import { textOf } from "./word-count";
import { SuggestionMarks } from "./extensions/suggestions";

/*
 * Tables on a real editor (Task 15): text in a cell is read like any other text, each cell its own
 * line, so find never matches across cells; a list in a cell numbers on its own; a table pasted from
 * Google Docs or Word stays a table; Tab moves through the cells and adds a row at the end; and
 * Format > Table's items each do one undo step's work, off with the reason outside a table.
 */

beforeAll(() => {
  // jsdom has no ClipboardEvent; ProseMirror makes one for a paste it's handed.
  globalThis.ClipboardEvent ??= class extends Event {} as unknown as typeof ClipboardEvent;
});

let editor: Editor | null = null;
function open(content: JSONContent | DocJSON): Editor {
  editor = new Editor({
    extensions: [
      StarterKit.configure({ orderedList: false }),
      NumberedList,
      Numbering,
      DocumentAttributes,
      NamedStyle,
      ...Tables,
      ...SuggestionMarks,
    ],
    content: content as JSONContent,
  });
  return editor;
}
afterEach(() => {
  editor?.destroy();
  editor = null;
});

function testUi(): DocUi {
  return {
    openLink: vi.fn(),
    openPageSetup: vi.fn(),
    download: vi.fn(),
    openFind: vi.fn(),
    openReplace: vi.fn(),
    openWordCount: vi.fn(),
    openChip: vi.fn(),
    newDocument: vi.fn(),
    openDocument: vi.fn(),
    makeCopy: vi.fn(),
    print: vi.fn(),
    saveNow: vi.fn(),
    share: vi.fn(),
    rename: vi.fn(),
    move: vi.fn(),
    trash: vi.fn(),
    inTrash: () => false,
    isShown: () => false,
    show: vi.fn(),
    openShortcuts: vi.fn(),
    openMenuSearch: vi.fn(),
    clipboardRefused: vi.fn(),
    openTable: vi.fn(),
    firmStyles: () => null,
    mayEditFirmStyles: () => false,
    saveFirmStyles: vi.fn(),
    notify: vi.fn(),
    openHeaderFooter: vi.fn(() => true),
    leaveNested: vi.fn(),
    nestedEditor: () => null,
    nestedOnly: () => false,
    openNote: vi.fn(() => false),
    openSpellCheck: vi.fn(),
    openFirmDictionary: vi.fn(),
    spelling: () => null,
    chooseImages: vi.fn(),
    openImageAlt: vi.fn(),
    openImageSize: vi.fn(),
    openMergeField: vi.fn(),
    openClauses: vi.fn(),
    saveAsClause: vi.fn(),
    saveAsTemplate: vi.fn(),
    images: { upload: vi.fn(), resolve: vi.fn(async () => ({})), notify: vi.fn() },
    addComment: vi.fn(),
    openComments: vi.fn(),
    canComment: () => true,
    mode: () => "editing",
    setMode: () => undefined,
    reviewSuggestions: () => undefined,
    phone: () => false,
    author: () => null,
    openVersions: vi.fn(),
    nameVersion: vi.fn(),
    toggleAssistant: vi.fn(),
    rewriteSelection: null,
    askSelection: null,
    helpMeWrite: null,
    draftWithAi: null,
    proofread: null,
    fillBlanks: null,
    translate: null,
  };
}

const p = (text: string): JSONContent => ({
  type: "paragraph",
  content: text ? [{ type: "text", text }] : [],
});
const cell = (...content: JSONContent[]): JSONContent => ({
  type: "tableCell",
  content: content.length ? content : [p("")],
});
const header = (text: string): JSONContent => ({ type: "tableHeader", content: [p(text)] });
const row = (...cells: JSONContent[]): JSONContent => ({ type: "tableRow", content: cells });
const table = (...rows: JSONContent[]): JSONContent => ({ type: "table", content: rows });
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });
const ol = (...items: string[]): JSONContent => ({
  type: "orderedList",
  attrs: { scheme: "decimal" },
  content: items.map((text) => ({ type: "listItem", content: [p(text)] })),
});

const SCHEDULE = doc(
  p("Schedule A"),
  table(
    row(header("Party"), header("Role")),
    row(cell(p("Acme Corp")), cell(p("Buyer"))),
    row(cell(p("Bellhaven Marine")), cell(p("Seller"))),
  ),
  p("Signed."),
);

/** The cell holding this text: the position just inside its paragraph. */
function inside(e: Editor, text: string): number {
  let found = -1;
  e.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text === text) found = pos;
    return found < 0;
  });
  if (found < 0) throw new Error(`No "${text}"`);
  return found;
}
const caretAt = (e: Editor, pos: number) =>
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, pos)));
/** Each row's cells' text, a header cell marked with *. */
const grid = (e: Editor): string[][] => {
  const t = e.state.doc.content.content.find((n) => n.type.name === "table");
  if (!t) return [];
  const rows: string[][] = [];
  t.forEach((r) => {
    const cells: string[] = [];
    r.forEach((c) => {
      const span = c.attrs.colspan > 1 ? `[${c.attrs.colspan}]` : "";
      cells.push(`${c.type.name === "tableHeader" ? "*" : ""}${c.textContent}${span}`);
    });
    rows.push(cells);
  });
  return rows;
};
const caretText = (e: Editor) => e.state.selection.$from.parent.textContent;
/** A key pressed in the text, as the browser sends it. */
const press = (e: Editor, key: string, shiftKey = false) =>
  e.view.someProp("handleKeyDown", (handle) =>
    handle(e.view, new KeyboardEvent("keydown", { key, shiftKey, bubbles: true })),
  );

describe("text in a table", () => {
  it("is a line per cell for find, which never matches across cells", () => {
    const e = open(SCHEDULE);
    const index = textIndex(e.state.doc);
    expect(index.text).toBe(
      "Schedule A\nParty\nRole\nAcme Corp\nBuyer\nBellhaven Marine\nSeller\nSigned.",
    );
    expect(findMatches(index.text, "Corp Buyer", { matchCase: false, regex: false })).toEqual([]);
    const [match] = findMatches(index.text, "Buyer", { matchCase: false, regex: false }) as {
      from: number;
      to: number;
    }[];
    const range = toDocRange(index, match!.from, match!.to)!;
    expect(e.state.doc.textBetween(range.from, range.to)).toBe("Buyer");
  });

  it("is in the saved plain text and the word count, each cell its own words", () => {
    const e = open(SCHEDULE);
    expect(bodyText(e.getJSON() as DocJSON).split("\n")).toEqual([
      "Schedule A",
      "Party",
      "Role",
      "Acme Corp",
      "Buyer",
      "Bellhaven Marine",
      "Seller",
      "Signed.",
    ]);
    const text = textOf(e.state.doc, 0, e.state.doc.content.size);
    expect(countWords(text).words).toBe(11);
    expect(text).not.toContain("CorpBuyer");
  });

  it("numbers a cell's list on its own, from 1", () => {
    const e = open(
      doc(
        ol("First", "Second"),
        table(row(cell(ol("In a cell", "Again")), cell(ol("Next cell")))),
        ol("Third"),
      ),
    );
    expect(labelsOf(e.state.doc).map((b) => `${b.label} ${b.node.textContent}`)).toEqual([
      "1. First",
      "2. Second",
      "1. In a cell",
      "2. Again",
      "1. Next cell",
      "1. Third",
    ]);
  });
});

describe("a pasted table", () => {
  it("from Google Docs stays a table", () => {
    const e = open(doc(p("")));
    e.view.pasteHTML(
      `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-5f1c2a7e-7fff-1234-abcd-0123456789ab"><div dir="ltr" style="margin-left:0pt;" align="left"><table style="border:none;border-collapse:collapse;"><colgroup><col width="301" /><col width="301" /></colgroup><tbody><tr style="height:0pt"><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">Party</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;">Role</span></p></td></tr><tr style="height:0pt"><td style="vertical-align:top;padding:5pt 5pt 5pt 5pt;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;">Acme Corp</span></p></td><td style="vertical-align:top;padding:5pt 5pt 5pt 5pt;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;">Buyer</span></p></td></tr></tbody></table></div></b>`,
    );
    expect(grid(e)).toEqual([
      ["Party", "Role"],
      ["Acme Corp", "Buyer"],
    ]);
  });

  it("from Word stays a table", () => {
    const e = open(doc(p("")));
    e.view.pasteHTML(
      `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><body lang=EN-US><!--StartFragment--><table class=MsoTableGrid border=1 cellspacing=0 cellpadding=0 style='border-collapse:collapse;border:none;mso-border-alt:solid windowtext .5pt;mso-yfti-tbllook:1184;mso-padding-alt:0in 5.4pt 0in 5.4pt'><tr style='mso-yfti-irow:0;mso-yfti-firstrow:yes'><td width=312 valign=top style='width:233.75pt;border:solid windowtext 1.0pt;padding:0in 5.4pt 0in 5.4pt'><p class=MsoNormal style='margin-bottom:0in;line-height:normal'><span lang=EN-US>Party<o:p></o:p></span></p></td><td width=312 valign=top style='width:233.75pt;border:solid windowtext 1.0pt;border-left:none;padding:0in 5.4pt 0in 5.4pt'><p class=MsoNormal style='margin-bottom:0in;line-height:normal'><span lang=EN-US>Role<o:p></o:p></span></p></td></tr><tr style='mso-yfti-irow:1;mso-yfti-lastrow:yes'><td width=312 valign=top style='width:233.75pt;border:solid windowtext 1.0pt;border-top:none;padding:0in 5.4pt 0in 5.4pt'><p class=MsoNormal style='margin-bottom:0in;line-height:normal'><span lang=EN-US>Bellhaven Marine<o:p></o:p></span></p></td><td width=312 valign=top style='width:233.75pt;border-top:none;border-left:none;border-bottom:solid windowtext 1.0pt;border-right:solid windowtext 1.0pt;padding:0in 5.4pt 0in 5.4pt'><p class=MsoNormal style='margin-bottom:0in;line-height:normal'><span lang=EN-US>Seller<o:p></o:p></span></p></td></tr></table><!--EndFragment--></body></html>`,
    );
    expect(grid(e)).toEqual([
      ["Party", "Role"],
      ["Bellhaven Marine", "Seller"],
    ]);
  });
});

describe("Tab in a table", () => {
  it("moves to the next cell and back, and adds a row from the last cell", () => {
    const e = open(SCHEDULE);
    caretAt(e, inside(e, "Acme Corp"));
    press(e, "Tab");
    expect(caretText(e)).toBe("Buyer");
    press(e, "Tab", true);
    expect(caretText(e)).toBe("Acme Corp");

    caretAt(e, inside(e, "Seller"));
    press(e, "Tab");
    expect(grid(e)).toHaveLength(4);
    expect(grid(e)[3]).toEqual(["", ""]);
    expect(e.state.selection.$from.node(-2).type.name).toBe("tableRow");
    expect(e.state.selection.$from.index(-3)).toBe(3);
  });
});

describe("Format > Table", () => {
  const ITEMS = [
    "table.insert_row_above",
    "table.insert_row_below",
    "table.insert_column_left",
    "table.insert_column_right",
    "table.delete_row",
    "table.delete_column",
    "table.delete_table",
    "table.merge_cells",
    "table.unmerge_cells",
    "table.header_row",
  ] as const;

  it("is off outside a table, saying why", () => {
    const e = open(SCHEDULE);
    const ui = testUi();
    caretAt(e, inside(e, "Signed."));
    for (const id of ITEMS) {
      expect(isEnabled(id, e, ui), id).toBe(false);
      expect(disabledReason(id, e, ui), id).toBe("Not in a table");
      expect(runCommand(id, e, ui), id).toBe(false);
    }
    // In text that can't be edited the page already says so: no reason here.
    e.setEditable(false);
    expect(disabledReason("table.insert_row_above", e, ui)).toBeNull();
  });

  it("adds and deletes rows and columns, each one undo step", () => {
    const e = open(SCHEDULE);
    const ui = testUi();
    caretAt(e, inside(e, "Acme Corp"));
    const before = grid(e);
    const step = (id: (typeof ITEMS)[number], after: string[][]) => {
      expect(isEnabled(id, e, ui), id).toBe(true);
      expect(disabledReason(id, e, ui), id).toBeNull();
      expect(runCommand(id, e, ui), id).toBe(true);
      expect(grid(e), id).toEqual(after);
      e.commands.undo();
      expect(grid(e), `${id} undone`).toEqual(before);
      caretAt(e, inside(e, "Acme Corp"));
    };
    step("table.insert_row_above", [
      ["*Party", "*Role"],
      ["", ""],
      ["Acme Corp", "Buyer"],
      ["Bellhaven Marine", "Seller"],
    ]);
    step("table.insert_row_below", [
      ["*Party", "*Role"],
      ["Acme Corp", "Buyer"],
      ["", ""],
      ["Bellhaven Marine", "Seller"],
    ]);
    step("table.insert_column_left", [
      ["*", "*Party", "*Role"],
      ["", "Acme Corp", "Buyer"],
      ["", "Bellhaven Marine", "Seller"],
    ]);
    step("table.insert_column_right", [
      ["*Party", "*", "*Role"],
      ["Acme Corp", "", "Buyer"],
      ["Bellhaven Marine", "", "Seller"],
    ]);
    step("table.delete_row", [
      ["*Party", "*Role"],
      ["Bellhaven Marine", "Seller"],
    ]);
    step("table.delete_column", [["*Role"], ["Buyer"], ["Seller"]]);
    step("table.delete_table", []);
  });

  it("merges selected cells and unmerges them, saying why when it can't", () => {
    const e = open(SCHEDULE);
    const ui = testUi();
    caretAt(e, inside(e, "Acme Corp"));
    expect(disabledReason("table.merge_cells", e, ui)).toBe("Select the cells to merge");
    expect(disabledReason("table.unmerge_cells", e, ui)).toBe("Not a merged cell");

    const cellAt = (text: string) => e.state.doc.resolve(inside(e, text)).before(-1);
    e.view.dispatch(
      e.state.tr.setSelection(
        CellSelection.create(e.state.doc, cellAt("Acme Corp"), cellAt("Buyer")),
      ),
    );
    expect(isEnabled("table.merge_cells", e, ui)).toBe(true);
    expect(runCommand("table.merge_cells", e, ui)).toBe(true);
    expect(grid(e)[1]).toEqual(["Acme CorpBuyer[2]"]);

    caretAt(e, inside(e, "Acme Corp"));
    expect(isEnabled("table.unmerge_cells", e, ui)).toBe(true);
    expect(runCommand("table.unmerge_cells", e, ui)).toBe(true);
    expect(grid(e)[1]).toHaveLength(2);
    e.commands.undo();
    e.commands.undo();
    expect(grid(e)[1]).toEqual(["Acme Corp", "Buyer"]);
  });

  it("turns the header row off and on, checked when it's on", () => {
    const e = open(SCHEDULE);
    const ui = testUi();
    caretAt(e, inside(e, "Acme Corp"));
    expect(isActive("table.header_row", e, ui)).toBe(true);
    // From any row: it's the table's first row.
    expect(runCommand("table.header_row", e, ui)).toBe(true);
    expect(grid(e)[0]).toEqual(["Party", "Role"]);
    expect(grid(e)[1]).toEqual(["Acme Corp", "Buyer"]);
    expect(isActive("table.header_row", e, ui)).toBe(false);
    e.commands.undo();
    expect(grid(e)[0]).toEqual(["*Party", "*Role"]);
    e.commands.undo();
    expect(grid(e)[0]).toEqual(["*Party", "*Role"]);
    runCommand("table.header_row", e, ui);
    expect(runCommand("table.header_row", e, ui)).toBe(true);
    expect(grid(e)[0]).toEqual(["*Party", "*Role"]);
    expect(isActive("table.header_row", e, ui)).toBe(true);
  });

  it("Insert > Table opens the grid picker, which puts in a table without a header row", () => {
    const e = open(doc(p("Before")));
    const ui = testUi();
    expect(runCommand("table", e, ui)).toBe(true);
    expect(ui.openTable).toHaveBeenCalledOnce();
    // What the picker asks for 3 × 4: three columns, four rows.
    e.chain().insertTable({ rows: 4, cols: 3, withHeaderRow: false }).run();
    expect(grid(e)).toEqual([
      ["", "", ""],
      ["", "", ""],
      ["", "", ""],
      ["", "", ""],
    ]);
  });
});

/** The table's drawn columns: each `<col>`'s width ("" for one the table shares out). */
const drawnColumns = (e: Editor) =>
  [...e.view.dom.querySelectorAll("table > colgroup > col")].map(
    (col) => (col as HTMLElement).style.width,
  );

/** Sets a column's width on every cell in it, as a drag of its border does: one transaction. */
function setColumnWidth(e: Editor, column: number, width: number) {
  const tr = e.state.tr;
  e.state.doc.descendants((node, pos) => {
    if (node.type.name !== "tableRow") return node.type.name !== "paragraph";
    let col = 0;
    node.forEach((c, offset) => {
      if (col === column)
        tr.setNodeMarkup(pos + 1 + offset, null, { ...c.attrs, colwidth: [width] });
      col += c.attrs.colspan as number;
    });
    return false;
  });
  e.view.dispatch(tr);
}

describe("a table's columns as drawn", () => {
  const THREE = doc(
    table(
      row(cell(p("A1")), cell(p("B1")), cell(p("C1"))),
      row(cell(p("A2")), cell(p("B2")), cell(p("C2"))),
    ),
  );

  it("is the table itself, with no box around it", () => {
    const e = open(THREE);
    const drawn = e.view.dom.querySelector("table")!;
    expect(drawn.parentElement).toBe(e.view.dom);
    expect(e.view.dom.querySelector(".tableWrapper")).toBeNull();
  });

  it("follows Delete column and undo: no empty column is left drawn", () => {
    const e = open(THREE);
    expect(drawnColumns(e)).toEqual(["", "", ""]);
    caretAt(e, inside(e, "B1"));
    expect(e.commands.deleteColumn()).toBe(true);
    expect(drawnColumns(e)).toEqual(["", ""]);
    expect(e.view.dom.querySelectorAll("tr:first-child > td")).toHaveLength(2);
    e.commands.undo();
    expect(drawnColumns(e)).toEqual(["", "", ""]);
  });

  it("has each column at its share of the text once all are set, so new margins need no change", () => {
    const e = open(THREE);
    for (const [column, width] of [300, 150, 150].entries()) setColumnWidth(e, column, width);
    expect(drawnColumns(e)).toEqual(["50%", "25%", "25%"]);
    e.commands.undo();
    e.commands.undo();
    e.commands.undo();
    expect(drawnColumns(e)).toEqual(["", "", ""]);
  });

  it("follows a width, its undo, and the column it was on going", () => {
    const e = open(THREE);
    setColumnWidth(e, 0, 300);
    expect(drawnColumns(e)).toEqual(["300px", "", ""]);
    e.commands.undo();
    expect(drawnColumns(e)).toEqual(["", "", ""]);
    e.commands.redo();
    expect(drawnColumns(e)).toEqual(["300px", "", ""]);
    caretAt(e, inside(e, "A1"));
    e.commands.deleteColumn();
    expect(drawnColumns(e)).toEqual(["", ""]);
  });
});
