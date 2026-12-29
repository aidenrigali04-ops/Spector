// @vitest-environment jsdom
import { doc, heading, para, passagesOf, type DocJSON, type WrittenBlock } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { DOC_EXTENSIONS } from "./doc-body";
import { labelsOf } from "./extensions/numbering";
import { acceptAllSuggestions, rejectAllSuggestions, setSuggesting, Suggesting, suggestionsIn } from "./extensions/suggestions";
import { blanksIn, blockAt, contentAt, labelsAt, placeAt, suggestWriting } from "./write-at";

/* New text into a real editor: after the caret's block, looking and numbered like what's there, and always a suggestion. */

let editor: Editor | null = null;
const me = { id: "00000000-0000-4000-8000-00000000000d", name: "Dana Okafor" };
const open = (content: DocJSON) => (editor = new Editor({ extensions: [...DOC_EXTENSIONS, Suggesting.configure({ author: () => me })], content }));
afterEach(() => {
  editor?.destroy();
  editor = null;
});

const item = (...content: (DocJSON | string)[]): DocJSON => ({ type: "listItem", content: content.map((c) => (typeof c === "string" ? para(c) : c)) });
const legal = (...items: DocJSON[]): DocJSON => ({ type: "orderedList", attrs: { scheme: "legal", start: null, continues: false }, content: items });
const LEASE = () => doc(heading(1, "Lease"), heading(3, "Rent"), legal(item("Rent is due monthly.", legal(item("By check."))), item("Notices are in writing.")), para("Signed by both."));
/** Just after `text` in the document. */
function after(e: Editor, text: string): number {
  let found = -1;
  e.state.doc.descendants((node, pos) => {
    const i = node.isText ? node.text!.indexOf(text) : -1;
    if (found < 0 && i >= 0) found = pos + i + text.length;
  });
  if (found < 0) throw new Error(`"${text}" isn't in the document`);
  return found;
}
function lines(e: Editor): string[] {
  const labels = new Map(labelsOf(e.state.doc).map(({ pos, kind, label }) => [kind === "item" ? pos + 1 : pos, label]));
  const out: string[] = [];
  e.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    out.push([labels.get(pos), node.textContent.replace(/\u200B/g, "")].filter(Boolean).join(" "));
    return false;
  });
  return out;
}
const FEE: WrittenBlock[] = [{ kind: "numbered", text: "Late charge. A late charge of 5% is due." }];
const SECTION: WrittenBlock[] = [{ kind: "heading", text: "Fees" }, { kind: "paragraph", text: "We bill monthly." }, { kind: "bullet", text: "By card." }, { kind: "bullet", text: "By check." }];

describe("where it goes", () => {
  it("is counted as the server counts the document's passages", () => {
    const e = open(LEASE());
    const passages = passagesOf(e.getJSON() as DocJSON);
    for (const p of passages) expect(blockAt(e.state.doc, after(e, p.text))).toBe(p.index);
    expect(blockAt(e.state.doc, 0)).toBeNull();
  });

  it("takes the level of the heading over it, and the numbering of the list before it", () => {
    const e = open(LEASE());
    expect(placeAt(e.state.doc, after(e, "in writing."))).toEqual({ level: 3, scheme: "legal" });
    expect(placeAt(e.state.doc, after(e, "Lease"))).toEqual({ level: 1, scheme: null });
    expect(placeAt(open(doc(para("Dear Marcus,"))).state.doc, 1)).toEqual({ level: 2, scheme: null });
  });

  it("looks like the paragraph before it, and not like one odd word in it or a table's small print", () => {
    const styled = (text: string, attrs: Record<string, unknown>): DocJSON => ({ type: "text", text, marks: [{ type: "textStyle", attrs }] });
    const book = { fontFamily: "Georgia", fontSize: "12pt", color: null };
    const block = (attrs: Record<string, unknown>, ...content: DocJSON[]): DocJSON => ({ type: "paragraph", attrs, content });
    const e = open(
      doc(
        block({ textAlign: "justify", lineHeight: "2" }, styled("Rent is due.", book)),
        { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [block({}, styled("Small print.", { ...book, fontSize: "8pt" }))] }] }] },
        para(""),
        block({}, styled("Two ", book), styled("sizes.", { ...book, fontSize: "20pt" })),
      ),
    );
    const [first] = contentAt(e.state.doc, after(e, "Small print.") + 5, [{ kind: "paragraph", text: "New." }]);
    expect(first).toMatchObject({ attrs: { textAlign: "justify", lineHeight: "2" }, content: [{ text: "New.", marks: [{ type: "textStyle", attrs: book }] }] });
    const [cell] = contentAt(e.state.doc, after(e, "Small print."), [{ kind: "bullet", text: "New." }]);
    expect(JSON.stringify(cell)).toContain('"8pt"');
    const [mixed] = contentAt(e.state.doc, after(e, "sizes."), [{ kind: "paragraph", text: "New." }]);
    expect(mixed!.content![0]!.marks).toBeUndefined();
  });

  it("gives the numbers it will have there, before it's there", () => {
    const e = open(LEASE());
    const at = after(e, "By check.");
    expect(labelsAt(e.state, at, FEE)).toEqual(["2."]);
    expect(labelsAt(e.state, after(e, "Signed by both."), [...SECTION, ...FEE])).toEqual([null, null, null, null, expect.stringMatching(/^\d\.$/)]);
    expect(lines(e)).toHaveLength(6);
  });
});

describe("putting it in", () => {
  it("is one suggestion of theirs while editing, numbered on from the list, and one undo", () => {
    const e = open(LEASE());
    const was = lines(e);
    expect(suggestWriting(e, FEE, after(e, "By check."))).toBe(true);
    expect(suggestionsIn(e.state.doc)).toHaveLength(1);
    expect(suggestionsIn(e.state.doc)[0]).toMatchObject({ by: me.id });
    acceptAllSuggestions(e);
    expect(lines(e)).toEqual(["Lease", "Rent", "1. Rent is due monthly.", "1.1 By check.", "2. Late charge. A late charge of 5% is due.", "3. Notices are in writing.", "Signed by both."]);
    e.commands.undo();
    e.commands.undo();
    expect(lines(e)).toEqual(was);
  });

  it("is the same while suggesting, and rejected it leaves the text as it was", () => {
    for (const suggesting of [false, true]) {
      const e = open(LEASE());
      const was = lines(e);
      setSuggesting(e, suggesting);
      expect(suggestWriting(e, SECTION, after(e, "Rent"))).toBe(true);
      expect(suggestionsIn(e.state.doc)).toHaveLength(1);
      expect(lines(e).slice(2, 6)).toEqual(["Fees", "We bill monthly.", "By card.", "By check."]);
      rejectAllSuggestions(e);
      expect(lines(e)).toEqual(was);
      e.destroy();
    }
  });

  it("goes in where it was asked for, wherever the caret is now, and takes a blank line's place", () => {
    const e = open(doc(para("One."), para(""), para("Two.")));
    const blank = after(e, "One.") + 2;
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, after(e, "Two."))));
    expect(suggestWriting(e, [{ kind: "paragraph", text: "Between." }], blank)).toBe(true);
    acceptAllSuggestions(e);
    expect(lines(e)).toEqual(["One.", "Between.", "Two."]);
  });

  it("isn't done when the document can't be edited", () => {
    const e = open(LEASE());
    e.setEditable(false);
    expect(suggestWriting(e, FEE, after(e, "By check."))).toBe(false);
    expect(suggestionsIn(e.state.doc)).toEqual([]);
  });
});

it("a blank is told apart from the words around it", () => {
  expect(blanksIn("Due in [NEEDED: number of days] days.")).toEqual([
    { text: "Due in ", blank: false },
    { text: "[NEEDED: number of days]", blank: true },
    { text: " days.", blank: false },
  ]);
  expect(blanksIn("No blanks.")).toEqual([{ text: "No blanks.", blank: false }]);
});
