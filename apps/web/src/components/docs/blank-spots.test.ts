// @vitest-environment jsdom
import { blanksIn, bodyText, doc, para, type DocJSON } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { carryBlanks, placeBlanks, placeBlanksAgain, putInBlanks, withValues, type PlacedBlank } from "./blank-spots";
import { DOC_EXTENSIONS } from "./doc-body";
import { DocChips } from "./extensions/mention";
import { acceptAllSuggestions, rejectAllSuggestions, setSuggesting, Suggesting } from "./extensions/suggestions";

/* A document's blanks in a real editor: found where they were read, followed as the text is edited, and filled one at a time or together. */

let editor: Editor | null = null;
let placed: readonly PlacedBlank[] = [];
const me = { id: "00000000-0000-4000-8000-00000000000d", name: "Dana Okafor" };
afterEach(() => {
  editor?.destroy();
  editor = null;
});
const field = (key: string, ...marks: string[]): DocJSON => ({ type: "mergeField", attrs: { key }, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const t = (text: string): DocJSON => ({ type: "text", text });
const LETTER = () =>
  doc(
    { type: "paragraph", content: [t("Dear "), field("Client.Name", "bold"), t(", we bill $____ per hour.")] },
    para("The [Hourly rate] is due monthly."),
    para("Late, the [Hourly rate] doubles."),
  );
/** The document open, with its blanks followed as it's edited: the client's name, the line, and the rate in two places. */
function open(content = LETTER()): Editor {
  const e = (editor = new Editor({ extensions: [...DOC_EXTENSIONS, DocChips({ onOpen: () => undefined, items: () => [], render: () => ({}) }), Suggesting.configure({ author: () => me })], content }));
  placed = placeBlanks(e.state.doc, blanksIn(content).blanks);
  e.on("transaction", ({ transaction }) => void (placed = carryBlanks(transaction, placed)));
  return e;
}
const put = (values: Record<number, string>) => {
  const map = new Map(Object.entries(values).map(([i, v]) => [Number(i), v]));
  placed = withValues(placed, map);
  return putInBlanks(editor!, placed, map);
};
const states = () => placed.map((p) => p.state);
const text = () => bodyText(editor!.getJSON() as DocJSON);
const before = (words: string) => {
  let at = -1;
  editor!.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text!.includes(words)) at = pos + node.text!.indexOf(words);
  });
  return at;
};

describe("a document's blanks in the editor", () => {
  it("are filled everywhere they are, in the way the text around them reads, as one step to undo", () => {
    const e = open();
    expect(states()).toEqual(["open", "open", "open", "open"]);
    expect(put({ 0: "Marcus Hale", 1: "$450 per hour", 2: "$450 per hour" })).toBe(4);
    expect(text()).toBe("Dear Marcus Hale, we bill $450 per hour.\nThe $450 per hour is due monthly.\nLate, the $450 per hour doubles.");
    expect(states()).toEqual(["filled", "filled", "filled", "filled"]);
    // The field's own formatting stays.
    expect(e.getJSON().content![0]!.content![1]).toEqual({ type: "text", text: "Marcus Hale", marks: [{ type: "bold" }] });
    e.commands.undo();
    expect(e.getJSON()).toMatchObject(LETTER());
    expect(states()).toEqual(["open", "open", "open", "open"]);
  });

  it("take another value once the first is undone, and none twice", () => {
    const e = open();
    put({ 2: "$450" });
    expect(put({ 2: "$475" })).toBe(0);
    expect(text()).toContain("The $450 is due");
    e.commands.undo();
    expect(put({ 2: "$475" })).toBe(2);
    expect(text()).toContain("The $475 is due");
  });

  it("are followed as the text around them is edited, and left alone once someone filled them by hand", () => {
    const e = open();
    e.commands.insertContentAt(0, "<p>New first line.</p>");
    e.commands.insertContentAt(before("Late,"), "If ");
    expect(states()).toEqual(["open", "open", "open", "open"]);
    e.commands.insertContentAt({ from: before("____"), to: before("____") + 4 }, "475");
    expect(states()).toEqual(["open", "gone", "open", "open"]);
    expect(put({ 1: "$450 per hour" })).toBe(0);
    expect(text()).toContain("we bill $475 per hour");
    e.commands.undo();
    expect(states()).toEqual(["open", "open", "open", "open"]);
    // Taken out in one place, the other is still filled.
    e.commands.deleteRange({ from: before("[Hourly rate] is"), to: before("[Hourly rate] is") + 13 });
    expect(put({ 2: "$450" })).toBe(1);
    expect(text()).toContain("If Late, the $450 doubles");
  });

  it("are found again when the whole text was put in anew, or changed before the answer came", () => {
    const e = open();
    e.commands.setContent(doc(para("A new start."), ...LETTER().content!) as never);
    expect(states()).toEqual(["open", "open", "open", "open"]);
    put({ 1: "$450 per hour" });
    expect(text()).toContain("we bill $450 per hour.");
    const later = placeBlanks(e.state.doc, blanksIn(LETTER()).blanks);
    expect(later.map((p) => p.state)).toEqual(["gone", "gone", "open", "open"]);
    expect(placeBlanksAgain(e.state.doc, blanksIn(LETTER()).blanks, placed).map((p) => p.state)).toEqual(["open", "filled", "open", "open"]);
  });

  it("go in as suggestions while suggesting: taken, they're filled, and turned down, they're blanks again", () => {
    for (const taken of [true, false]) {
      const e = open();
      setSuggesting(e, true);
      expect(put({ 0: "Marcus Hale", 1: "$450 per hour" })).toBe(2);
      expect(states()).toEqual(["filled", "filled", "open", "open"]);
      expect(put({ 0: "Jordan Pike" })).toBe(0);
      if (taken) acceptAllSuggestions(e);
      else rejectAllSuggestions(e);
      expect(states()).toEqual(taken ? ["filled", "filled", "open", "open"] : ["open", "open", "open", "open"]);
      expect(text().split("\n")[0]).toBe(taken ? "Dear Marcus Hale, we bill $450 per hour." : bodyText(LETTER()).split("\n")[0]);
      e.destroy();
    }
  });

  it("aren't filled in a document that can't be edited", () => {
    const e = open();
    e.setEditable(false);
    expect(put({ 0: "Marcus Hale" })).toBe(0);
    expect(states()[0]).toBe("open");
  });
});
