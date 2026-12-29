// @vitest-environment jsdom
import { bullets, clauseFromDocs, doc, heading, para, type DocJSON } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { AllSelection, TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { afterEach, describe, expect, it } from "vitest";
import { insertClause, selectedBlocks } from "./clauses";
import { DOC_EXTENSIONS } from "./doc-body";
import { labelsOf } from "./extensions/numbering";
import { acceptAllSuggestions, rejectAllSuggestions, setSuggesting, Suggesting } from "./extensions/suggestions";

/*
 * A clause into a real editor and out of one: whole blocks after the caret's own, its numbers going on from the list
 * they land after, one undo step, a suggestion while suggesting; and what's selected as blocks that stand alone.
 */

let editor: Editor | null = null;
function open(content: DocJSON): Editor {
  editor = new Editor({
    extensions: [...DOC_EXTENSIONS, Suggesting.configure({ author: () => ({ id: "00000000-0000-4000-8000-00000000000d", name: "Dana Okafor" }) })],
    content,
  });
  return editor;
}
afterEach(() => {
  editor?.destroy();
  editor = null;
});

const item = (...content: (DocJSON | string)[]): DocJSON => ({ type: "listItem", content: content.map((c) => (typeof c === "string" ? para(c) : c)) });
const legal = (...items: DocJSON[]): DocJSON => ({ type: "orderedList", attrs: { scheme: "legal", start: null, continues: false }, content: items });
const cell = (...content: DocJSON[]): DocJSON => ({ type: "tableCell", content });
const table = (...rows: string[][]): DocJSON => ({ type: "table", content: rows.map((r) => ({ type: "tableRow", content: r.map((t) => cell(para(t))) })) });

function at(e: Editor, text: string): number {
  let found = -1;
  e.state.doc.descendants((node, pos) => {
    const i = node.isText ? node.text!.indexOf(text) : -1;
    if (found < 0 && i >= 0) found = pos + i;
  });
  if (found < 0) throw new Error(`"${text}" isn't in the document`);
  return found;
}
const caret = (e: Editor, text: string) => e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, at(e, text) + 1)));
const select = (e: Editor, from: string, to: string) =>
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, at(e, from), at(e, to) + to.length)));

/** Each line of the document with its number. */
function numbered(e: Editor): string[] {
  // An item's number is on its first paragraph, just inside it.
  const labels = new Map(labelsOf(e.state.doc).map(({ pos, kind, label }) => [kind === "item" ? pos + 1 : pos, label]));
  const lines: string[] = [];
  e.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const label = labels.get(pos);
    lines.push(`${label ? `${label} ` : ""}${node.textContent}`);
    return false;
  });
  return lines;
}
/** The words of a block, whatever holds them. */
const plain = (blocks: DocJSON[]) => JSON.stringify(blocks).match(/"text":"[^"]*"/g)?.map((t) => t.slice(8, -1)) ?? [];

describe("inserting a clause", () => {
  it("goes after the paragraph the caret is in, whole, with the caret at its end", () => {
    const e = open(doc(para("First."), para("Last.")));
    caret(e, "First");
    expect(insertClause(e, [heading(2, "Fees"), para("Billed monthly.")])).toBe(true);
    expect(numbered(e)).toEqual(["First.", "Fees", "Billed monthly.", "Last."]);
    e.commands.insertContent("!");
    expect(numbered(e)[2]).toBe("Billed monthly.!");
  });

  it("is one step to undo", () => {
    const e = open(doc(para("First.")));
    caret(e, "First");
    const before = e.getJSON();
    insertClause(e, [para("A"), table(["B"])]);
    e.commands.undo();
    expect(e.getJSON()).toEqual(before);
  });

  it("takes the place of an empty line, and leaves a line after a table at the end", () => {
    const e = open(doc(para("First."), para()));
    e.commands.focus("end");
    insertClause(e, [table(["Work", "Rate"])]);
    expect(e.getJSON().content!.map((n) => n.type)).toEqual(["paragraph", "table", "paragraph"]);
    e.commands.insertContent("After");
    expect(numbered(e)).toEqual(["First.", "Work", "Rate", "After"]);
  });

  it("goes on with the numbers of the list it lands in, whichever level the caret is at", () => {
    const e = open(doc(legal(item("Term"), item("Fees", legal(item("Hourly"), item("Fixed"))), item("Notices")), para("Signed.")));
    caret(e, "Hourly");
    expect(insertClause(e, [legal(item("Interest", legal(item("Late bills"))))])).toBe(true);
    expect(numbered(e)).toEqual(["1. Term", "2. Fees", "2.1 Hourly", "2.2 Fixed", "3. Interest", "3.1 Late bills", "4. Notices", "Signed."]);
  });

  it("takes the place of an item with nothing in it, and of that item only", () => {
    const blank = (e: Editor) => e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, at(e, "Term") + "Term".length + 4)));
    const terms = doc(legal(item("Term"), item(""), item("Notices")), para("Signed."));
    const e = open(terms);
    blank(e);
    expect(e.state.selection.$to.parent.content.size).toBe(0);
    expect(insertClause(e, [legal(item("Interest"), item("Costs"))])).toBe(true);
    expect(numbered(e)).toEqual(["1. Term", "2. Interest", "3. Costs", "4. Notices", "Signed."]);
    e.commands.undo();
    expect(numbered(e)).toEqual(["1. Term", "2. ", "3. Notices", "Signed."]);
    e.destroy();
    const suggesting = open(terms);
    setSuggesting(suggesting, true);
    blank(suggesting);
    expect(insertClause(suggesting, [legal(item("Interest"))])).toBe(true);
    rejectAllSuggestions(suggesting);
    expect(numbered(suggesting)).toEqual(["1. Term", "2. ", "3. Notices", "Signed."]);
  });

  it("goes on from the list just before it, and not from one of another kind", () => {
    const e = open(doc(legal(item("Term"), item("Fees")), para("Signed.")));
    caret(e, "Fees");
    insertClause(e, [legal(item("Interest")), para("As agreed.")]);
    expect(numbered(e)).toEqual(["1. Term", "2. Fees", "3. Interest", "As agreed.", "Signed."]);

    const other = open(doc(bullets(["A point"]), para("Signed.")));
    caret(other, "A point");
    insertClause(other, [legal(item("Interest"))]);
    expect(numbered(other)).toEqual(["A point", "1. Interest", "Signed."]);
  });

  it("goes in the cell the caret is in", () => {
    const e = open(doc(table(["Work", "Rate"]), para("After.")));
    caret(e, "Work");
    insertClause(e, [para("Drafting"), para("Review")]);
    const first = e.state.doc.firstChild!.firstChild!.firstChild!;
    expect(first.textBetween(0, first.content.size, "|")).toBe("Work|Drafting|Review");
  });

  it("refuses what this document can't hold, and changes nothing", () => {
    const e = open(doc(para("First.")));
    const before = e.state.doc;
    expect(insertClause(e, [{ type: "newerThing" }])).toBe(false);
    expect(insertClause(e, [{ type: "orderedList", content: [] }])).toBe(false);
    expect(insertClause(e, [])).toBe(false);
    e.setEditable(false);
    expect(insertClause(e, [para("A")])).toBe(false);
    expect(e.state.doc.eq(before)).toBe(true);
  });

  it("is a suggestion while suggesting: rejected, it's gone; accepted, it's there", () => {
    for (const [answer, lines] of [
      [rejectAllSuggestions, ["First.", "Last."]],
      [acceptAllSuggestions, ["First.", "Fees", "1. Hourly", "2. Fixed", "Last."]],
    ] as const) {
      const e = open(doc(para("First."), para("Last.")));
      setSuggesting(e, true);
      caret(e, "First");
      expect(insertClause(e, [heading(1, "Fees"), legal(item("Hourly"), item("Fixed"))])).toBe(true);
      expect(JSON.stringify(e.getJSON())).toContain('"insertion"');
      answer(e);
      expect(numbered(e)).toEqual(lines);
      e.destroy();
    }
  });
});

describe("what's selected, as a clause", () => {
  it("is nothing with only a caret", () => {
    const e = open(doc(para("First.")));
    caret(e, "First");
    expect(selectedBlocks(e.state)).toEqual([]);
  });

  it("is the words chosen in a paragraph, and the blocks across several", () => {
    const e = open(doc(heading(1, "Fees"), para("Billed monthly."), para("Due in 30 days.")));
    select(e, "monthly", "monthly");
    expect(plain(selectedBlocks(e.state))).toEqual(["monthly"]);
    select(e, "Fees", "Due in");
    const blocks = selectedBlocks(e.state);
    expect(blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "paragraph"]);
    expect(plain(blocks)).toEqual(["Fees", "Billed monthly.", "Due in"]);
  });

  it("leaves out a paragraph the selection only touches", () => {
    const e = open(doc(para("Before."), legal(item("One"), item("Two"))));
    const from = at(e, "Before.") + "Before.".length;
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, from, at(e, "Two"))));
    const blocks = selectedBlocks(e.state);
    expect(plain(blocks)).toEqual(["One"]);
  });

  it("keeps the items chosen, with their scheme, and numbers from one where it goes", () => {
    const e = open(doc(legal(item("Term"), item("Fees", legal(item("Hourly"), item("Fixed"))), item("Notices"))));
    select(e, "Fees", "Notices");
    const saved = clauseFromDocs(selectedBlocks(e.state));
    expect(plain(saved)).toEqual(["Fees", "Hourly", "Fixed", "Notices"]);
    const next = open(doc(para("Before."), para("After.")));
    caret(next, "Before");
    insertClause(next, saved);
    expect(numbered(next)).toEqual(["Before.", "1. Fees", "1.1 Hourly", "1.2 Fixed", "2. Notices", "After."]);
  });

  it("is a list of its own from one level down, in the scheme of the whole", () => {
    const e = open(doc(legal(item("Fees", { type: "orderedList", content: [item("Hourly"), item("Fixed")] }))));
    select(e, "Hourly", "Fixed");
    const [list] = selectedBlocks(e.state);
    expect(list).toMatchObject({ type: "orderedList", attrs: { scheme: "legal" } });
    expect(plain([list!])).toEqual(["Hourly", "Fixed"]);
  });

  it("takes the whole of an item when it starts below the item's own line", () => {
    const e = open(doc(legal(item("Fees", legal(item("Hourly"))), item("Notices"))));
    select(e, "Hourly", "Notices");
    expect(plain(selectedBlocks(e.state))).toEqual(["Fees", "Hourly", "Notices"]);
    const after = open(doc(legal(item("Term"), item("Fees", legal(item("Hourly"), item("Fixed")))), para("As agreed.")));
    select(after, "Fixed", "As agreed.");
    expect(plain(selectedBlocks(after.state))).toEqual(["Fees", "Hourly", "Fixed", "As agreed."]);
  });

  it("is an item when all of it is chosen, and a paragraph when some words are", () => {
    const e = open(doc(legal(item("Late bills carry interest."))));
    select(e, "Late", "interest.");
    expect(selectedBlocks(e.state)[0]!.type).toBe("orderedList");
    select(e, "bills", "carry");
    expect(selectedBlocks(e.state)[0]!.type).toBe("paragraph");
  });

  it("is a cell's text from one cell, and a table from several", () => {
    const e = open(doc(table(["Work", "Rate"], ["Drafting", "$400"])));
    select(e, "Drafting", "Drafting");
    expect(selectedBlocks(e.state).map((b) => b.type)).toEqual(["paragraph"]);
    const cells: number[] = [];
    e.state.doc.descendants((node, pos) => {
      if (node.type.name === "tableCell") cells.push(pos);
    });
    e.view.dispatch(e.state.tr.setSelection(CellSelection.create(e.state.doc, cells[2]!, cells[3])));
    const [chosen] = selectedBlocks(e.state);
    expect(chosen!.type).toBe("table");
    expect(plain([chosen!])).toEqual(["Drafting", "$400"]);
  });

  it("is everything with the whole document chosen, less the line the editor keeps after a table", () => {
    const e = open(doc(heading(1, "Fees"), legal(item("Hourly")), table(["A"])));
    e.view.dispatch(e.state.tr.setSelection(new AllSelection(e.state.doc)));
    expect(clauseFromDocs(selectedBlocks(e.state)).map((b) => b.type)).toEqual(["heading", "orderedList", "table"]);
  });
});

