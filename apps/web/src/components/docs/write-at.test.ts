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
    expect(labelsAt(e.state, at, FEE)).toEqual(["1.2"]);
    expect(labelsAt(e.state, after(e, "due monthly."), FEE)).toEqual(["2."]);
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
    expect(lines(e)).toEqual(["Lease", "Rent", "1. Rent is due monthly.", "1.1 By check.", "1.2 Late charge. A late charge of 5% is due.", "2. Notices are in writing.", "Signed by both."]);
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

  const AFTER = (...blocks: string[]) => blocks.map((b): WrittenBlock => ({ kind: ({ p: "paragraph", h: "heading", b: "bullet", n: "numbered" } as const)[b[0] as "p"], text: b.slice(2) }));
  const CLAUSES = () => doc(para("Terms."), legal(item("One."), item("Two."), item("Three."), item("Four.")), para("Signed by both."));
  const MIDDLE: [string, string[], string[]][] = [
    ["a clause", ["n New."], ["2. Two.", "3. New.", "4. Three."]],
    ["a clause and its own points", ["n New:", "b a;", "b b."], ["2. Two.", "3. New:", "a;", "b.", "4. Three."]],
    ["a clause that goes on in a paragraph", ["n New.", "p More."], ["2. Two.", "3. New.", "More.", "4. Three."]],
    ["a paragraph", ["p New."], ["2. Two.", "New.", "3. Three."]],
    ["points", ["b a;", "b b."], ["2. Two.", "a;", "b.", "3. Three."]],
    ["a paragraph and its list", ["p New:", "n a;", "n b."], ["2. Two.", "New:", "2.1 a;", "2.2 b.", "3. Three."]],
    ["a section", ["h New", "n a.", "n b."], ["2. Two.", "3. New", "3.1 a.", "3.2 b.", "4. Three."]],
    ["a section of text", ["h New", "p Text.", "b a."], ["2. Two.", "3. New", "Text.", "a.", "4. Three."]],
  ];
  it.each(MIDDLE)("%s in the middle of a list goes right after its item, and its numbers are the ones shown", (_, draft, between) => {
    for (const suggesting of [false, true]) {
      const e = open(CLAUSES());
      const was = JSON.stringify(e.getJSON());
      setSuggesting(e, suggesting);
      const shown = labelsAt(e.state, after(e, "Two."), AFTER(...draft));
      expect(suggestWriting(e, AFTER(...draft), after(e, "Two."))).toBe(true);
      const got = lines(e);
      expect(got).toEqual(["Terms.", "1. One.", ...between, expect.stringMatching(/^\d\. Four\.$/), "Signed by both."]);
      expect(AFTER(...draft).map((b, i) => [shown[i], b.text].filter(Boolean).join(" "))).toEqual(got.slice(3, 3 + draft.length));
      rejectAllSuggestions(e);
      expect(JSON.stringify(e.getJSON())).toBe(was);
      e.commands.undo();
      e.destroy();
    }
  });

  it("at the end of a list is after it, and a section's clauses go on from its numbers", () => {
    const at = (draft: string[], text = "Four.", content = CLAUSES()) => {
      const e = open(content);
      expect(suggestWriting(e, AFTER(...draft), after(e, text))).toBe(true);
      acceptAllSuggestions(e);
      const got = lines(e);
      e.destroy();
      return got.slice(got.findIndex((l) => l.endsWith(text)) + 1);
    };
    expect(at(["p New."])).toEqual(["New.", "Signed by both."]);
    expect(at(["n New.", "p More."])).toEqual(["5. New.", "More.", "Signed by both."]);
    expect(at(["b a."])).toEqual(["a.", "Signed by both."]);
    expect(at(["h New", "n a.", "n b."])).toEqual(["New", "5. a.", "6. b.", "Signed by both."]);
    // A paragraph's own list starts at 1. So does each section's, where the document's do.
    expect(at(["p New:", "n a."])).toEqual(["New:", "1. a.", "Signed by both."]);
    const SECTIONS = doc(heading(2, "Rent"), legal(item("One.")), heading(2, "Use"), legal(item("Four.")), para("Signed by both."));
    expect(at(["h New", "n a."], "Four.", SECTIONS)).toEqual(["New", "1. a.", "Signed by both."]);
    // Clauses numbered on after it stay numbered on.
    const SPLIT = doc(legal(item("One.")), para("Note."), { ...legal(item("Two.")), attrs: { scheme: "legal", start: null, continues: true } }, para("Signed by both."));
    expect(at(["p New:", "n a."], "Note.", SPLIT)).toEqual(["New:", "2. a.", "3. Two.", "Signed by both."]);
  });

  it("takes an empty item's place, or an empty line's in an item", () => {
    const e = open(doc(legal(item("One."), item(""), item("Three.")), para("Signed by both.")));
    const empty = after(e, "One.") + 4;
    expect(e.state.doc.resolve(empty).parent.content.size).toBe(0);
    expect(suggestWriting(e, AFTER("p New."), empty)).toBe(true);
    acceptAllSuggestions(e);
    expect(lines(e)).toEqual(["1. One.", "2. New.", "3. Three.", "Signed by both."]);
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
