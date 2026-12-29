// @vitest-environment jsdom
import { blanksIn, bodyText, doc, para, type DocJSON } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { carryBlanks, fitsIn, followBlanks, placeBlanks, putInBlanks, withValues, type PlacedBlank } from "./blank-spots";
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
    // By how the whole line read when it was asked about: one whose line changed isn't guessed at.
    expect(placeBlanks(e.state.doc, blanksIn(LETTER()).blanks).map((p) => p.state)).toEqual(["gone", "gone", "open", "open"]);
  });

  const PHASES = (...lines: string[]) => doc(...lines.map((l) => para(l)));
  const phase = (n: number, fee = "$____") => `Phase ${n} is billed at a flat fee of ${fee}.`;
  /** The blanks followed from when they were asked for, then edited, and then the answer. */
  const answered = (content: DocJSON, edit: (e: Editor) => void) => {
    const e = open(content);
    const followed = followBlanks(e);
    edit(e);
    followed.take(blanksIn(content).blanks);
    placed = followed.placed;
    followed.stop();
    return e;
  };
  const type = (e: Editor, words: string, instead: string) => e.commands.insertContentAt({ from: before(words), to: before(words) + words.length }, instead);

  it("are never taken for another that reads like them, when the text changed while the answer was on its way", () => {
    answered(PHASES(phase(1), phase(2)), (e) => type(e, "1 is billed at a flat fee of $____", "1 is billed at a flat fee of $1,111"));
    expect(put({ 0: "$1,000", 1: "$2,000" })).toBe(1);
    expect(text()).toBe(`${phase(1, "$1,111")}\n${phase(2, "$2,000")}`);
    answered(PHASES(phase(1), phase(2), phase(3)), (e) => e.commands.insertContentAt(0, "<p>A new first line.</p>"));
    expect(put({ 0: "$1,000", 1: "$2,000", 2: "$3,000" })).toBe(3);
    expect(text()).toBe(["A new first line.", phase(1, "$1,000"), phase(2, "$2,000"), phase(3, "$3,000")].join("\n"));
  });

  it("are followed one by one where they read exactly alike, and let go where nobody can tell which is which", () => {
    const LINES = PHASES("The rent is $____.", "The rent is $____.", "The rent is $____.");
    answered(LINES, (e) => type(e, "The rent is $____", "The rent is $450"));
    expect(states()).toEqual(["gone", "open", "open"]);
    expect(put({ 1: "$2,000", 2: "$3,000" })).toBe(2);
    expect(text()).toBe("The rent is $450.\nThe rent is $2,000.\nThe rent is $3,000.");
    // A newer save is put in, where one of the three is filled: which, nobody can tell.
    const e = open(LINES);
    e.commands.setContent(PHASES("The rent is $____.", "The rent is $450.", "The rent is $____.") as never);
    expect(states()).toEqual(["gone", "gone", "gone"]);
    expect(put({ 0: "$1", 1: "$2", 2: "$3" })).toBe(0);
    // Edited just before it was read, so the answer counts from another place.
    const other = open(PHASES("A line.", "The rent is $____.", "The rent is $____."));
    const followed = followBlanks(other);
    followed.take(blanksIn(PHASES("The rent is $____.", "The rent is $____.")).blanks);
    expect(followed.placed.map((p) => p.state)).toEqual(["gone", "gone"]);
  });

  it("never go in over one another", () => {
    const e = open(PHASES("The rent is $____."));
    const [one] = placed;
    const both = [one!, { ...one!, blank: 1 }];
    const values = new Map([[0, "$1,000"], [1, "$2,000"]]);
    expect(putInBlanks(e, withValues(both, values), values)).toBe(0);
    expect(text()).toBe("The rent is $____.");
  });

  it("are both found again when two that touch are filled and undone", () => {
    const e = open(PHASES("To [Tenant name][Tenant address] now."));
    expect(put({ 0: "Ines Okoro", 1: " of Portland" })).toBe(2);
    expect(text()).toBe("To Ines Okoroof Portland now.");
    expect(states()).toEqual(["filled", "filled"]);
    e.commands.undo();
    expect(states()).toEqual(["open", "open"]);
  });

  it("take no value the words around them don't go with", () => {
    const [rent] = blanksIn(PHASES("The rent is $____ per month.")).blanks;
    expect(fitsIn("$14,200 a month", rent!)).toBe(true);
    expect(fitsIn("$12,000 a year", rent!)).toBe(false);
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
