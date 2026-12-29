// @vitest-environment jsdom
import { docToMarkup, FEE_TABLE, fieldsIn, markupToDoc, type PMDoc } from "@spector/core/agreements";
import type { DocJSON, DocWriting, WrittenBlock } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { AGREEMENT_EXTENSIONS } from "./agreement-editor";
import { docOf } from "./rearrange";
import { IN_AN_AGREEMENT } from "./write-at";

/* A clause Spector found or wrote, put into a real draft's editor: where one picked from the library goes, as the lawyer's own edit. */

let editor: Editor;
const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));
const open = (doc: PMDoc) => void editors.push((editor = new Editor({ extensions: AGREEMENT_EXTENSIONS, content: doc })));
const lines = () => docToMarkup(docOf(editor)).split("\n\n");
/** Somewhere in the paragraph with these words. */
const at = (words: string) => {
  let place = -1;
  editor.state.doc.descendants((n, pos) => void (place < 0 && n.isTextblock && n.textContent.includes(words) && (place = pos + 2)));
  return place;
};
type Written = Extract<DocWriting, { status: "written" }>;
const writing = (blocks: WrittenBlock[], kept?: Written["kept"]): Written => ({ status: "written", blocks, from: [], records: [], needed: [], unsure: [], ...(kept ? { kept } : {}) });
const COSTS: WrittenBlock[] = [{ kind: "heading", text: "Costs" }, { kind: "paragraph", text: "The Client pays costs." }];

const LETTER = "# Letter\n\nDear Jordan,\n\n## Scope\n\nWe act in the lease.\n\nNothing else.\n\n## Fees\n\nWe bill monthly.\n\nSigned: [[signature:client]]";

describe("a clause put into a draft", () => {
  it("goes after the section it was asked for in, with a heading like the others', and one undo takes it back", () => {
    open(markupToDoc(LETTER));
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, " Thanks.");
    const before = lines();
    expect(IN_AN_AGREEMENT.putIn(editor, writing(COSTS), at("We act"))).toBe(true);
    expect(lines().slice(3, 8)).toEqual(["We act in the lease.", "Nothing else.", "## Costs", "The Client pays costs.", "## Fees"]);
    editor.commands.undo();
    expect(lines()).toEqual(before);
  });

  it("goes after the paragraph when it has no heading, and at the end but before the signatures when the caret was nowhere yet", () => {
    open(markupToDoc(LETTER));
    IN_AN_AGREEMENT.putIn(editor, writing([{ kind: "paragraph", text: "Nor any appeal." }]), at("We act"));
    expect(lines().slice(3, 6)).toEqual(["We act in the lease.", "Nor any appeal.", "Nothing else."]);
    IN_AN_AGREEMENT.putIn(editor, writing(COSTS), 1);
    expect(lines().slice(-3)).toEqual(["## Costs", "The Client pays costs.", "Signed: [[signature:client]]"]);
    // Asked for among the signatures: before them, too.
    IN_AN_AGREEMENT.putIn(editor, writing([{ kind: "paragraph", text: "Last words." }]), at("Signed"));
    expect(lines().slice(-2)).toEqual(["Last words.", "Signed: [[signature:client]]"]);
  });

  it("opens in bold in a letter whose sections do", () => {
    open(markupToDoc("# Letter\n\n**1. Scope.** We act in the lease.\n\n**2. Fees.** We bill monthly.\n\nSigned: [[signature:client]]"));
    IN_AN_AGREEMENT.putIn(editor, writing(COSTS), at("We act"));
    expect(lines()[2]).toBe("**Costs.** The Client pays costs.");
  });

  it("is the library's own content when it's that, with its values as values and its fields its own each time", () => {
    open(markupToDoc(LETTER));
    const kept = { id: "c1", title: "Costs", starter: false, content: markupToDoc("## Costs\n\n{{Client.Name}} pays costs. [[initials:client]]") as DocJSON };
    // The lines are what the card shows. They aren't what goes in.
    for (let i = 0; i < 2; i++) expect(IN_AN_AGREEMENT.putIn(editor, writing(COSTS, kept), at("We act"))).toBe(true);
    expect(lines().filter((l) => l.startsWith("{{Client.Name}} pays costs."))).toHaveLength(2);
    const initials = fieldsIn(docOf(editor)).filter((f) => f.kind === "initials");
    expect(new Set(initials.map((f) => f.id)).size).toBe(2);
  });

  it("has an agreement's variable where its words stand for one", () => {
    open(markupToDoc(LETTER));
    const live = [{ reads: "[Hourly rate]", key: "Fee.HourlyRate" }];
    IN_AN_AGREEMENT.putIn(editor, { ...writing([{ kind: "paragraph", text: "The rate is [Hourly rate] an hour." }]), live }, at("We act"));
    expect(lines()).toContain("The rate is {{Fee.HourlyRate}} an hour.");
  });

  it("goes right after a fee table that's selected, as one picked from the library does", () => {
    const doc = markupToDoc(LETTER);
    const table = { type: FEE_TABLE, attrs: { rows: [{ service: "Filing", detail: null, charge: "flat", cents: 90_000, quantity: 1 }] } };
    open({ ...doc, content: [...doc.content.slice(0, 4), table, ...doc.content.slice(4)] });
    let pos = -1;
    editor.state.doc.forEach((n, offset) => void (n.type.name === FEE_TABLE && (pos = offset)));
    editor.commands.setNodeSelection(pos);
    const place = editor.state.selection.to;
    expect(IN_AN_AGREEMENT.after(editor, place)).toBe(3);
    IN_AN_AGREEMENT.putIn(editor, writing([{ kind: "paragraph", text: "Costs are extra." }]), place);
    expect(docOf(editor).content.slice(4, 7).map((n) => n.content?.[0]?.text ?? n.type)).toEqual([FEE_TABLE, "Costs are extra.", "Nothing else."]);
  });

  it("changes nothing when the text can't be changed now", () => {
    open(markupToDoc(LETTER));
    editor.setEditable(false);
    expect(IN_AN_AGREEMENT.putIn(editor, writing(COSTS), at("We act"))).toBe(false);
    expect(lines()).toEqual(docToMarkup(markupToDoc(LETTER)).split("\n\n"));
  });
});

describe("where the server is told it goes", () => {
  it("is after the last words before that place, as it counts them, a fee table not among them", () => {
    const doc = markupToDoc(LETTER);
    const table = { type: FEE_TABLE, attrs: { rows: [{ service: "Filing", detail: null, charge: "flat", cents: 90_000, quantity: 1 }] } };
    open({ ...doc, content: [...doc.content.slice(0, 4), table, ...doc.content.slice(4)] });
    expect(IN_AN_AGREEMENT.after(editor, at("We act"))).toBe(3);
    expect(IN_AN_AGREEMENT.after(editor, at("Nothing else"))).toBe(4);
    // Nowhere yet: after "We bill monthly.", before the signatures.
    expect(IN_AN_AGREEMENT.after(editor, 1)).toBe(6);
    open({ type: "doc", content: [{ type: "paragraph" }] });
    expect(IN_AN_AGREEMENT.after(editor, 1)).toBeNull();
  });

  it("numbers a list's items from one, through the bullets under them", () => {
    const kinds: WrittenBlock["kind"][] = ["heading", "numbered", "bullet", "numbered", "paragraph", "numbered"];
    expect(IN_AN_AGREEMENT.labels(editor, 0, kinds.map((kind) => ({ kind, text: "x" })))).toEqual([null, "1.", null, "2.", null, "1."]);
  });
});
