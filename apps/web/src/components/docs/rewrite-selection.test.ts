// @vitest-environment jsdom
import { footnote, para, rewritePieces, type DocJSON, type RewrittenPiece } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { afterEach, describe, expect, it } from "vitest";
import { DOC_EXTENSIONS } from "./doc-body";
import { DocChips } from "./extensions/mention";
import { acceptAllSuggestions, rejectAllSuggestions, suggestionsIn } from "./extensions/suggestions";
import { holdWords, spotsOf, suggestRewrite, targetsAt, wordsAt, type Spot } from "./rewrite-selection";

/* A rewrite on a real editor: what's selected as the server reads it, and the new words put in as suggestions. */

let editor: Editor;
afterEach(() => editor.destroy());

const chip: DocJSON = { type: "mention", attrs: { kind: "client", id: "c1", label: "Bellhaven Marine" } };
const t = (text: string, ...marks: string[]): DocJSON => ({ type: "text", text, marks: marks.map((type) => ({ type })) });
const open = (...content: DocJSON[]) => (editor = new Editor({ extensions: [...DOC_EXTENSIONS, DocChips({ onOpen: () => {}, items: () => [], render: () => ({}) })], content: { type: "doc", content } }));
const words = (json: DocJSON): string => json.text ?? (json.content ?? []).map(words).join("");
const lines = () => ((editor.getJSON() as DocJSON).content ?? []).map(words);
/** The place of these words in the document. */
function spot(text: string, upTo = text): Spot {
  let [from, to] = [-1, -1];
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText) return;
    if (from < 0 && node.text!.includes(text)) from = pos + node.text!.indexOf(text);
    if (node.text!.includes(upTo)) to = pos + node.text!.indexOf(upTo) + upTo.length;
  });
  return { from, to };
}
const me = { id: "p1", name: "Dana Okafor" };

/** What the server makes of the selection, with each piece's words changed by `edit`. */
function rewritten(spots: Spot[], edit: (before: string) => string): { pieces: RewrittenPiece[]; spots: Spot[] } {
  const targets = targetsAt(editor.state.doc, spots);
  const read = rewritePieces(editor.getJSON() as DocJSON, targets.map((x) => x.target));
  if (!("pieces" in read)) throw new Error(read.bar);
  return { pieces: read.pieces.map(({ text, ...piece }) => ({ ...piece, before: text, after: edit(text) })), spots: targets.map((x) => x.spot) };
}

describe("what's selected", () => {
  it("is a stretch of each paragraph, out to whole words, as the server reads it from the saved text", () => {
    open(para("Provider shall give notice."), { type: "paragraph" }, { type: "paragraph", content: [t("Fees of "), chip, footnote("A note."), t(" are due.")] });
    const picked = targetsAt(editor.state.doc, [spot("vider", " are d")]);
    expect(picked.map((x) => [x.target.index, x.target.start])).toEqual([[0, 0], [2, 0]]);
    expect(picked[1]!.target.text.endsWith(" are due")).toBe(true);
    expect(rewritePieces(editor.getJSON() as DocJSON, picked.map((x) => x.target))).toMatchObject({ pieces: [{ text: "Provider shall give notice." }, { kept: [{ reads: "Bellhaven Marine" }, { reads: "a footnote" }] }] });
  });

  it("has words, or is nothing to work on", () => {
    open(para("One — two."), { type: "paragraph", content: [chip] });
    expect(holdWords(editor.state.doc, [spot("One")])).toBe(true);
    expect(holdWords(editor.state.doc, [spot(" — ")])).toBe(false);
    expect(targetsAt(editor.state.doc, [spot(" — ")])).toEqual([]);
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 1)));
    expect(spotsOf(editor.state)).toEqual([]);
    expect(wordsAt(editor.state.doc, [{ from: 1, to: editor.state.doc.content.size }])).toBe("One — two.\nBellhaven Marine");
  });

  it("is a table's cells in their order, whichever way they were dragged over", () => {
    const cell = (text: string): DocJSON => ({ type: "tableCell", content: [para(text)] });
    open({ type: "table", content: [{ type: "tableRow", content: ["Storage", "Monthly", "$500"].map(cell) }] });
    const cells: number[] = [];
    editor.state.doc.descendants((node, pos) => void (node.type.name === "tableCell" && cells.push(pos)));
    for (const [anchor, head] of [[0, 2], [2, 0]] as const) {
      editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[anchor]!, cells[head]!)));
      const spots = spotsOf(editor.state);
      expect(wordsAt(editor.state.doc, spots)).toBe("Storage\nMonthly\n$500");
      expect(targetsAt(editor.state.doc, spots).map((x) => x.target.text)).toEqual(["Storage", "Monthly", "$500"]);
    }
  });

  it("is shown as it would read with what's suggested in it", () => {
    const change = (type: string, text: string): DocJSON => ({ type: "text", text, marks: [{ type, attrs: { id: type, by: "p2", name: "Sam" } }] });
    open({ type: "paragraph", content: [t("Within "), change("deletion", "thirty"), change("insertion", "sixty"), t(" days.")] });
    expect(wordsAt(editor.state.doc, [spot("Within", "days.")])).toBe("Within sixty days.");
    expect(wordsAt(editor.state.doc, [spot("thirty")])).toBe("thirty");
  });
});

describe("a rewrite put in", () => {
  it("is one suggestion for each paragraph, of the words that change, in this person's name", () => {
    open(para("Provider shall give notice prior to raising the fee."), para("Client shall pay."));
    const { pieces, spots } = rewritten([spot("Provider", "pay.")], (s) => s.replace("shall", "must").replace("prior to", "before"));
    expect(suggestRewrite(editor, pieces, spots, me)).toBe(true);
    const made = suggestionsIn(editor.state.doc);
    expect(made).toHaveLength(2);
    expect(made[0]).toMatchObject({ by: "p1", name: "Dana Okafor", deleted: "shall … prior to", inserted: "must … before" });
    acceptAllSuggestions(editor);
    expect(lines()).toEqual(["Provider must give notice before raising the fee.", "Client must pay."]);
  });

  it("is taken back by rejecting it, and by one undo", () => {
    const was = ["Provider shall give notice prior to raising the fee."];
    open(para(was[0]!));
    const go = () => {
      const { pieces, spots } = rewritten([spot("Provider", "fee.")], () => "Notice comes first.");
      expect(suggestRewrite(editor, pieces, spots, me)).toBe(true);
    };
    go();
    rejectAllSuggestions(editor);
    expect(lines()).toEqual(was);
    go();
    editor.commands.undo();
    expect(lines()).toEqual(was);
    expect(suggestionsIn(editor.state.doc)).toEqual([]);
  });

  it("keeps chips, footnotes and the formatting around and under the words", () => {
    open({ type: "paragraph", content: [t("The client "), t("shall pay", "bold"), t(" "), chip, footnote("A note."), t(" prior to closing.")] });
    const { pieces, spots } = rewritten([spot("The client", "closing.")], (s) => s.replace("shall pay", "must pay").replace("prior to", "before"));
    expect(suggestRewrite(editor, pieces, spots, me)).toBe(true);
    acceptAllSuggestions(editor);
    const [p] = (editor.getJSON() as DocJSON).content!;
    expect(p!.content!.map((n) => n.text ?? n.type)).toEqual(["The client ", "must pay", " ", "mention", "footnote", " before closing."]);
    expect(p!.content![1]!.marks).toMatchObject([{ type: "bold" }]);
  });

  it("looks like all the words it replaces, not like the first of them", () => {
    open({ type: "paragraph", content: [t("Provider", "bold", "italic"), t(" shall give", "italic"), t(" notice.")] });
    const { pieces, spots } = rewritten([spot("Provider", "give")], () => "Notice comes first from");
    expect(suggestRewrite(editor, pieces, spots, me)).toBe(true);
    acceptAllSuggestions(editor);
    const [p] = (editor.getJSON() as DocJSON).content!;
    expect(p!.content!.map((n) => [n.text, (n.marks ?? []).map((m) => m.type)])).toEqual([["Notice comes first from", ["italic"]], [" notice.", []]]);
  });

  it("isn't put in where a suggestion can't be made, or would take another's place", () => {
    const shall = (spots: Spot[], was: string) => suggestRewrite(editor, [{ index: 0, start: 0, end: was.length, before: was, after: was.replace("shall", "must"), kept: [] }], spots, me);
    // Code takes no suggestion: the words would go in as if they'd always been there.
    open({ type: "paragraph", content: [t("Provider "), t("shall", "code"), t(" pay.")] });
    expect(shall([spot("Provider", "pay.")], "Provider shall pay.")).toBe(false);
    editor.commands.setContent({ type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text: "Provider shall pay." }] }] });
    expect(shall([spot("Provider", "pay.")], "Provider shall pay.")).toBe(false);
    expect(lines()[0]).toBe("Provider shall pay.");
    // Somebody suggested it in bold: that suggestion stays.
    const bold = { type: "modification", attrs: { id: "m", by: "p2", name: "Sam", type: "mark", attrName: null, previousValue: null, newValue: null } };
    editor.commands.setContent({ type: "doc", content: [{ type: "paragraph", content: [t("Provider "), { type: "text", text: "shall", marks: [{ type: "bold" }, bold] }, t(" pay.")] }] });
    expect(shall([spot("Provider", "pay.")], "Provider shall pay.")).toBe(false);
    // The whole paragraph is suggested out.
    editor.commands.setContent({ type: "doc", content: [{ ...para("Provider shall pay."), marks: [{ type: "deletion", attrs: { id: "d", by: "p2", name: "Sam" } }] } as DocJSON] });
    expect(shall([spot("Provider", "pay.")], "Provider shall pay.")).toBe(false);
  });

  it("isn't put in over text that changed, or that has a suggestion in it since", () => {
    open(para("Provider shall give notice."));
    const { pieces, spots } = rewritten([spot("Provider", "notice.")], (s) => s.replace("shall", "must"));
    editor.view.dispatch(editor.state.tr.insertText("will", spot("shall").from, spot("shall").to));
    expect(suggestRewrite(editor, pieces, spots, me)).toBe(false);
    expect(lines()).toEqual(["Provider will give notice."]);

    editor.commands.setContent({ type: "doc", content: [para("Provider shall give notice.")] });
    const { from, to } = spot("give");
    editor.view.dispatch(editor.state.tr.addMark(from, to, editor.schema.marks.deletion!.create({ id: "s", by: "p2", name: "Sam" })));
    expect(suggestRewrite(editor, pieces, spots, me)).toBe(false);
  });
});
