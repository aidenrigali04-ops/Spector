// @vitest-environment jsdom
import { longAgreement, numberDocument, type DocJSON } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { TextSelection } from "@tiptap/pm/state";
import type { Decoration } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setStyle } from "./commands";
import { DocumentAttributes, replaceDocument } from "./extensions/document";
import { NamedStyle } from "./extensions/named-style";
import { Tables } from "./extensions/table";
import {
  NumberedList,
  Numbering,
  continueNumbering,
  currentHeadingNumbering,
  currentListScheme,
  labelsOf,
  numberingKey,
  plainTextOf,
  restartNumbering,
  setHeadingNumbering,
  setListScheme,
  touchesNumbering,
} from "./extensions/numbering";
import { SuggestionMarks } from "./extensions/suggestions";

/*
 * Legal numbering on a real editor: the labels are the core's rules, drawn as decorations that typing
 * never rebuilds; a change to a list's or a heading's structure replaces only the labels it changed;
 * the commands (a scheme, Restart, Continue, Heading numbering) are each one undo step; copied as
 * plain text the labels lead their paragraphs; pasted plain text keeps its "1." as text and a pasted
 * <ol> is a list.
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
      // The long agreement has schedule tables, as the editor's documents may.
      ...Tables,
      ...SuggestionMarks,
    ],
    content: content as JSONContent,
  });
  return editor;
}
// The editor reads the selection on a short timer after a change. One still pending when the file ends would fire
// after jsdom is gone ("document is not defined") and fail the whole run though every test passed (CI, 2026-12-28).
afterAll(() => new Promise((done) => setTimeout(done, 100)));

afterEach(() => {
  editor?.destroy();
  editor = null;
});

const p = (text: string): JSONContent => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const li = (text: string, ...nested: JSONContent[]): JSONContent => ({
  type: "listItem",
  content: [p(text), ...nested],
});
const ol = (attrs: Record<string, unknown>, ...items: JSONContent[]): JSONContent => ({
  type: "orderedList",
  attrs,
  content: items,
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });

const state = (e: Editor) => numberingKey.getState(e.state)!;
/** The labels as drawn: each decoration's label, in order. */
const drawn = (e: Editor) =>
  state(e)
    .decorations.find()
    .sort((a, b) => a.from - b.from)
    .map((d) => d.spec.label as string);
/** Each label's decoration, by the text of the block it's on. */
const byText = (e: Editor) =>
  new Map(
    state(e)
      .decorations.find()
      .map((d) => [e.state.doc.nodeAt(d.from)!.textContent, d] as [string, Decoration]),
  );
/** The position just inside the block whose text starts with `text`. */
function inside(e: Editor, text: string): number {
  let found = -1;
  e.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isTextblock && node.textContent.startsWith(text)) found = pos + 1;
    return found < 0;
  });
  if (found < 0) throw new Error(`No block "${text}"`);
  return found;
}
/** Each numbered list at the top: its start, and how many items. */
const lists = (e: Editor) =>
  e
    .getJSON()
    .content?.filter((n) => n.type === "orderedList")
    .map((n) => [n.attrs?.start, n.content?.length]);
const caret = (e: Editor, text: string, offset = 0) =>
  e.view.dispatch(
    e.state.tr.setSelection(TextSelection.create(e.state.doc, inside(e, text) + offset)),
  );

describe("the labels", () => {
  it("are the core's, for the editor's own document", () => {
    const content = longAgreement(12, 1, { footnotes: false });
    const e = open(content);
    const labels = numberDocument(content).map((b) => b.label);
    expect(labelsOf(e.state.doc).map((l) => l.label)).toEqual(labels);
    expect(drawn(e)).toEqual(labels);
    expect(state(e).builds).toBe(1);
  });

  it("aren't rebuilt by typing inside a paragraph, a numbered one or not", () => {
    const e = open(longAgreement(6, 1, { footnotes: false }));
    const before = state(e);
    const specs = new Set(before.decorations.find().map((d) => d.spec));
    const labels = drawn(e);

    // In a plain paragraph, then in a list item's paragraph, then a mark and a deletion.
    e.view.dispatch(e.state.tr.insertText("Further, ", inside(e, "Between Northwind")));
    const item = labelsOf(e.state.doc)[3]!.pos + 2; // the start of the item's paragraph
    e.view.dispatch(e.state.tr.insertText("typed ", item));
    e.view.dispatch(e.state.tr.addMark(item, item + 5, e.state.schema.marks.bold!.create()));
    e.view.dispatch(e.state.tr.delete(item, item + 2));

    const after = state(e);
    expect(after.builds).toBe(before.builds);
    expect(drawn(e)).toEqual(labels);
    // The same decorations, moved with the text: none made again.
    for (const d of after.decorations.find()) expect(specs.has(d.spec)).toBe(true);
  });

  it("are worked out again when a list's structure changes, replacing only those that changed", () => {
    const e = open(
      doc(
        ol({}, li("one"), li("two"), li("three"), li("four")),
        p("between"),
        ol({ scheme: "outline" }, li("alpha"), li("beta")),
      ),
    );
    expect(drawn(e)).toEqual(["1.", "2.", "3.", "4.", "I.", "II."]);
    const before = byText(e);

    // Deleting item 2: the items after it renumber, the rest keep their decorations.
    const from = inside(e, "two") - 2;
    e.view.dispatch(e.state.tr.delete(from, from + e.state.doc.nodeAt(from)!.nodeSize));
    expect(drawn(e)).toEqual(["1.", "2.", "3.", "I.", "II."]);
    expect(state(e).builds).toBe(2);
    const after = byText(e);
    expect(after.get("one")!.spec).toBe(before.get("one")!.spec);
    expect(after.get("alpha")!.spec).toBe(before.get("alpha")!.spec);
    expect(after.get("three")!.spec).not.toBe(before.get("three")!.spec);

    // Undo puts every label back.
    e.commands.undo();
    expect(drawn(e)).toEqual(["1.", "2.", "3.", "4.", "I.", "II."]);
  });

  it("follow a re-levelled item: Tab makes 1.2 into (a) in a legal list", () => {
    const e = open(doc(ol({ scheme: "legal" }, li("one", ol({}, li("sub"), li("next"))))));
    expect(drawn(e)).toEqual(["1.", "1.1", "1.2"]);
    caret(e, "next");
    e.commands.sinkListItem("listItem");
    expect(drawn(e)).toEqual(["1.", "1.1", "(a)"]);
    e.commands.liftListItem("listItem");
    expect(drawn(e)).toEqual(["1.", "1.1", "1.2"]);
  });

  it("follow a section cut with its sub-items and pasted further down, and undo puts them back", () => {
    const e = open(
      doc(
        ol({ scheme: "legal" }, li("Fees", ol({}, li("Rate"), li("Invoices"))), li("Term")),
        p("between"),
        ol({ scheme: "legal", continues: true }, li("Notices")),
      ),
    );
    const before = drawn(e);
    expect(before).toEqual(["1.", "1.1", "1.2", "2.", "3."]);
    const now = () => numberDocument(e.getJSON() as DocJSON).map((b) => b.label);

    // Cut "Fees" and its sub-items, as a person selects them: from its start to the end of "Invoices".
    const from = inside(e, "Fees");
    e.view.dispatch(
      e.state.tr.setSelection(
        TextSelection.create(e.state.doc, from, inside(e, "Invoices") + "Invoices".length),
      ),
    );
    const { dom } = e.view.serializeForClipboard(e.state.selection.content());
    e.view.dispatch(e.state.tr.deleteSelection());
    e.view.dispatch(closeHistory(e.state.tr));
    expect(drawn(e)).toEqual(["1.", "2."]);
    expect(drawn(e)).toEqual(now());

    // Paste it on a new item after "Notices".
    caret(e, "Notices", "Notices".length);
    e.commands.splitListItem("listItem");
    e.view.dispatch(closeHistory(e.state.tr));
    e.view.pasteHTML(dom.innerHTML);
    expect(e.state.doc.textContent).toContain("NoticesFeesRateInvoices");
    expect(drawn(e)).toEqual(["1.", "2.", "3.", "3.1", "3.2"]);
    expect(drawn(e)).toEqual(now());

    while (e.can().undo()) e.commands.undo();
    expect(drawn(e)).toEqual(before);
  });
});

describe("which changes renumber", () => {
  it("is a change to a list, an item or a heading, or to the document's settings: not typing or marks", () => {
    const e = open(
      doc(p("plain"), ol({}, li("one"), li("two")), {
        type: "heading",
        attrs: { level: 1 },
        content: [{ type: "text", text: "Title" }],
      }),
    );
    const at = inside(e, "one");
    expect(touchesNumbering(e.state.tr.insertText("x", at))).toBe(false);
    expect(touchesNumbering(e.state.tr.insertText("x", inside(e, "plain")))).toBe(false);
    expect(
      touchesNumbering(e.state.tr.addMark(at, at + 2, e.state.schema.marks.bold!.create())),
    ).toBe(false);
    expect(touchesNumbering(e.state.tr.split(at + 1, 2))).toBe(true); // Enter in an item: a new item
    expect(touchesNumbering(e.state.tr.split(inside(e, "plain") + 2))).toBe(false); // Enter in a paragraph
    const heading = inside(e, "Title") - 1;
    expect(touchesNumbering(e.state.tr.setNodeAttribute(heading, "level", 2))).toBe(true);
    expect(touchesNumbering(e.state.tr.setDocAttribute("headingNumbering", "legal"))).toBe(true);
    expect(touchesNumbering(e.state.tr.setDocAttribute("header", { type: "doc" }))).toBe(false);
    expect(touchesNumbering(e.state.tr.delete(at - 2, at + 5))).toBe(true); // the first item, whole
    // Typing in a heading, and taking a letter out of one, leave it a heading.
    expect(touchesNumbering(e.state.tr.insertText("x", heading + 2))).toBe(false);
    expect(touchesNumbering(e.state.tr.delete(heading + 2, heading + 3))).toBe(false);
  });
});

describe("a heading put in or taken out", () => {
  const h1 = (text: string): JSONContent => ({
    type: "heading",
    attrs: { level: 1 },
    content: [{ type: "text", text }],
  });
  /** Numbered headings, with a legal list under the second, which numbers on from it. */
  const open3 = () =>
    open({
      ...doc(
        h1("Alpha"),
        p("one"),
        h1("Beta"),
        p("after"),
        ol({ scheme: "legal" }, li("clause")),
        h1("Gamma"),
      ),
      attrs: { headingNumbering: "legal" },
    });
  /** The labels drawn are the document's as it is now, worked out once more for the change. */
  function expectRelabelled(e: Editor, builds: number, labels: string[]) {
    expect(drawn(e)).toEqual(labels);
    expect(labelsOf(e.state.doc).map((l) => l.label)).toEqual(labels);
    expect(state(e).builds).toBe(builds + 1);
  }
  const BEFORE = ["1.", "2.", "2.1", "3."];
  const WITHOUT_BETA = ["1.", "1.1", "2."];

  it.each(["normal", "title", "subtitle"] as const)(
    "renumbers when a heading becomes %s text",
    (style) => {
      const e = open3();
      expect(drawn(e)).toEqual(BEFORE);
      caret(e, "Beta");
      setStyle(e, style);
      expectRelabelled(e, 1, WITHOUT_BETA);
      e.commands.undo();
      expect(drawn(e)).toEqual(BEFORE);
    },
  );

  it("renumbers when Backspace or Delete joins a heading to the paragraph before it", () => {
    const e = open3();
    caret(e, "Beta");
    e.commands.keyboardShortcut("Backspace");
    expect(e.state.doc.textContent).toContain("oneBeta");
    expectRelabelled(e, 1, WITHOUT_BETA);

    const d = open3();
    caret(d, "one", "one".length);
    d.commands.keyboardShortcut("Delete");
    expect(d.state.doc.textContent).toContain("oneBeta");
    expectRelabelled(d, 1, WITHOUT_BETA);
  });

  it("renumbers when a selection across a heading is deleted", () => {
    const e = open3();
    const from = inside(e, "one") + 1;
    e.view.dispatch(
      e.state.tr.setSelection(TextSelection.create(e.state.doc, from, inside(e, "after") + 1)),
    );
    e.view.dispatch(e.state.tr.deleteSelection());
    expect(e.state.doc.textContent).toContain("ofter");
    expectRelabelled(e, 1, WITHOUT_BETA);
  });

  it("renumbers when a paragraph becomes a heading, or an item of a list", () => {
    const e = open3();
    caret(e, "after");
    setStyle(e, "heading1");
    expectRelabelled(e, 1, ["1.", "2.", "3.", "3.1", "4."]);

    const list = open(doc(ol({}, li("one")), p("between"), ol({ continues: true }, li("two"))));
    expect(drawn(list)).toEqual(["1.", "2."]);
    caret(list, "between");
    list.commands.wrapInList("orderedList");
    expectRelabelled(list, 1, ["1.", "1.", "2."]);
  });

  it("doesn't renumber for typing in a heading", () => {
    const e = open3();
    const specs = new Set(
      state(e)
        .decorations.find()
        .map((d) => d.spec),
    );
    e.view.dispatch(e.state.tr.insertText("The ", inside(e, "Beta")));
    e.view.dispatch(e.state.tr.delete(inside(e, "The Beta"), inside(e, "The Beta") + 1));
    expect(state(e).builds).toBe(1);
    expect(drawn(e)).toEqual(BEFORE);
    for (const d of state(e).decorations.find()) expect(specs.has(d.spec)).toBe(true);
  });
});

describe("the commands", () => {
  it("make a paragraph a legal list, as one undo step, and change the scheme from a nested item", () => {
    const e = open(doc(p("one")));
    caret(e, "one");
    expect(setListScheme(e, "legal")).toBe(true);
    expect(e.getJSON().content?.[0]).toMatchObject({
      type: "orderedList",
      attrs: { scheme: "legal" },
    });
    expect(currentListScheme(e)).toBe("legal");
    e.commands.undo();
    expect(e.getJSON().content?.[0]?.type).toBe("paragraph");

    const nested = open(doc(ol({}, li("one", ol({}, li("sub"))))));
    caret(nested, "sub");
    expect(currentListScheme(nested)).toBe("decimal");
    setListScheme(nested, "outline");
    expect(nested.getJSON().content?.[0]?.attrs?.scheme).toBe("outline");
    expect(drawn(nested)).toEqual(["I.", "A."]);
  });

  it("restart at 1 from a later item by splitting the list there, as one undo step", () => {
    const e = open(doc(ol({}, li("one"), li("two"), li("three"))));
    caret(e, "two");
    expect(restartNumbering(e)).toBe(true);
    expect(lists(e)).toEqual([
      [null, 1],
      [1, 2],
    ]);
    expect(drawn(e)).toEqual(["1.", "1.", "2."]);
    e.commands.undo();
    expect(lists(e)).toEqual([[null, 3]]);
    expect(drawn(e)).toEqual(["1.", "2.", "3."]);
  });

  it("restart a list that continues from its first item, and continue one after a paragraph", () => {
    const e = open(doc(ol({}, li("one"), li("two")), p("between"), ol({}, li("three"))));
    expect(drawn(e)).toEqual(["1.", "2.", "1."]);
    caret(e, "three");
    expect(continueNumbering(e)).toBe(true);
    expect(e.getJSON().content?.[2]?.attrs).toMatchObject({ start: null, continues: true });
    expect(drawn(e)).toEqual(["1.", "2.", "3."]);
    e.view.dispatch(closeHistory(e.state.tr));
    expect(restartNumbering(e)).toBe(true);
    expect(e.getJSON().content?.[2]?.attrs).toMatchObject({ start: 1, continues: false });
    expect(drawn(e)).toEqual(["1.", "2.", "1."]);
    // Already restarted at its first item: nothing to do.
    expect(restartNumbering(e)).toBe(false);
    e.commands.undo();
    expect(drawn(e)).toEqual(["1.", "2.", "3."]);
  });

  it("number the headings by a doc-attribute step: one undo step, saved with the content", () => {
    const heading = (level: number, text: string): JSONContent => ({
      type: "heading",
      attrs: { level },
      content: [{ type: "text", text }],
    });
    const e = open(
      doc(heading(1, "Terms"), ol({ scheme: "legal" }, li("fees")), heading(2, "Payment")),
    );
    expect(currentHeadingNumbering(e)).toBeNull();
    expect(drawn(e)).toEqual(["1."]);
    expect(setHeadingNumbering(e, "legal")).toBe(true);
    expect(e.getJSON().attrs).toMatchObject({ headingNumbering: "legal", styles: null });
    expect(drawn(e)).toEqual(["1.", "1.1", "1.2"]);
    expect(setHeadingNumbering(e, "legal")).toBe(false);
    e.commands.undo();
    expect(e.state.doc.attrs.headingNumbering).toBeNull();
    expect(drawn(e)).toEqual(["1."]);
  });

  it("opens and replaces text with its settings", () => {
    const content = longAgreement(2, 1, { footnotes: false });
    const e = open(content);
    expect(currentHeadingNumbering(e)).toBe("legal");
    replaceDocument(e, { type: "doc", content: [{ type: "paragraph" }] }, { emitUpdate: false });
    expect(currentHeadingNumbering(e)).toBeNull();
    replaceDocument(e, content, { emitUpdate: false });
    expect(currentHeadingNumbering(e)).toBe("legal");
    expect(drawn(e)).toEqual(numberDocument(content).map((b) => b.label));
  });
});

describe("the clipboard", () => {
  it("copies plain text with each numbered paragraph's label, a line each", () => {
    const e = open(
      doc(p("Terms:"), ol({ scheme: "legal" }, li("Fees", ol({}, li("Late fees")))), p("End.")),
    );
    e.commands.selectAll();
    expect(plainTextOf(e.state)).toBe("Terms:\n1. Fees\n1.1 Late fees\nEnd.");
    // From inside an item: its label isn't copied, the next one's is.
    const from = inside(e, "Fees") + 1;
    e.view.dispatch(
      e.state.tr.setSelection(TextSelection.create(e.state.doc, from, inside(e, "Late fees") + 4)),
    );
    expect(plainTextOf(e.state)).toBe("ees\n1.1 Late");
    expect(e.view.serializeForClipboard(e.state.selection.content()).text).toBe("ees\n1.1 Late");
  });

  it("keeps pasted plain text's own numbers as text, and makes a pasted <ol> a numbered list", () => {
    const e = open(doc(p("")));
    e.view.pasteText("1. Fees\n2. Costs");
    expect(e.getJSON().content?.map((n) => n.type)).not.toContain("orderedList");
    expect(e.state.doc.textContent).toContain("1. Fees");

    const pasted = open(doc(p("")));
    pasted.view.pasteHTML("<ol><li><p>Fees</p></li><li><p>Costs</p></li></ol>");
    const list = pasted.getJSON().content?.find((n) => n.type === "orderedList");
    expect(list?.attrs).toMatchObject({ start: null, scheme: null, continues: false });
    expect(pasted.state.doc.textContent).toBe("FeesCosts");
    expect(drawn(pasted)).toEqual(["1.", "2."]);
  });
});
