// @vitest-environment jsdom
import { Editor, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it } from "vitest";
import {
  FindHighlight,
  PLAIN_FIND,
  endFind,
  findStateOf,
  setFind,
  startingQuery,
} from "./extensions/find-highlight";
import { DocChips } from "./extensions/mention";
import { statusOf } from "./find-box";
import { replaceAll, replaceCurrent } from "./find-replace";

/*
 * Find and replace on a real editor: Replace all from the last match back, in the formatting of the
 * text it replaces, as one undo step; Replace one at a time; no match ever takes in a chip, so no
 * Replace removes one; what ⌘F starts from; and the dialog's options ending with it.
 */

/** Task 12's smart chip, the `mention` node: an inline atom, one place in the document. */
const Chip = DocChips({ onOpen: () => undefined, items: () => [], render: () => ({}) });
const ACME = {
  type: "mention",
  attrs: { kind: "client", id: "c1", label: "Acme", date: null },
};

const regex = { matchCase: false, regex: true };
const text = (value: string, ...marks: string[]): JSONContent => ({
  type: "text",
  text: value,
  ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
const doc = (...paragraphs: JSONContent[][]): JSONContent => ({
  type: "doc",
  content: paragraphs.map((content) => ({ type: "paragraph", content })),
});

let editor: Editor | null = null;
function open(content: JSONContent): Editor {
  editor = new Editor({
    extensions: [StarterKit, Chip, FindHighlight.configure({ budgetMs: 60_000 })],
    content,
  });
  return editor;
}
afterEach(() => {
  editor?.destroy();
  editor = null;
});

/** The first paragraph's content, as JSON. */
const firstParagraph = (e: Editor) => e.getJSON().content?.[0]?.content;

describe("find's time budget", () => {
  it("cuts a live search short past its budget, keeping what it found, and says so", () => {
    const content = doc([text("fee")], [text("fee")], [text("fee")]);
    editor = new Editor({
      extensions: [StarterKit, Chip, FindHighlight.configure({ budgetMs: -1 })],
      content,
    });
    setFind(editor, "fee", { matchCase: false, regex: false });
    expect(findStateOf(editor.state)).toMatchObject({ cut: true, matches: [expect.anything()] });
    editor.destroy();
    open(content);
    setFind(editor!, "fee", { matchCase: false, regex: false });
    expect(findStateOf(editor!.state)).toMatchObject({
      cut: false,
      matches: [{}, {}, {}].map(() => expect.anything()),
    });
  });
});

describe("Replace all", () => {
  it("replaces two matches in one paragraph with longer text, each in its first character's formatting, as one undo step", () => {
    const e = open(doc([text("c", "bold"), text("at and cat sat.")]));
    const before = e.getJSON();
    setFind(e, "cat", PLAIN_FIND);
    expect(findStateOf(e.state).matches).toHaveLength(2);

    expect(replaceAll(e, "lion")).toEqual({ replaced: 2, more: false });
    expect(e.getText()).toBe("lion and lion sat.");
    // The first "cat" began bold, so its "lion" is bold; the second began plain.
    expect(firstParagraph(e)).toEqual([text("lion", "bold"), text(" and lion sat.")]);
    expect(findStateOf(e.state).matches).toHaveLength(0);

    e.commands.undo();
    expect(e.getJSON()).toEqual(before);
  });

  it("fills $1 from each match", () => {
    const e = open(doc([text("Smith v. Jones; Doe v. Roe")]));
    setFind(e, "(\\w+) v\\. (\\w+)", regex);
    expect(replaceAll(e, "$2 v. $1")).toEqual({ replaced: 2, more: false });
    expect(e.getText()).toBe("Jones v. Smith; Roe v. Doe");
  });

  it("never takes in a chip: a regular expression's . replaces the text around it and leaves it", () => {
    const e = open(doc([text("Pay "), ACME, text(" now")]));
    setFind(e, ".", regex);
    expect(replaceAll(e, "x").replaced).toBe(8);
    expect(firstParagraph(e)).toEqual([text("xxxx"), ACME, text("xxxx")]);
  });

  it("replaces nothing in a document that can't be edited", () => {
    const e = open(doc([text("cat and cat")]));
    e.setEditable(false);
    setFind(e, "cat", PLAIN_FIND);
    expect(findStateOf(e.state).matches).toHaveLength(2);
    expect(replaceAll(e, "dog")).toEqual({ replaced: 0, more: false });
    expect(replaceCurrent(e, "dog")).toBe(false);
    expect(e.getText()).toBe("cat and cat");
  });
});

describe("Replace", () => {
  it("replaces the current match, makes the next one current, and is its own undo step", () => {
    const e = open(doc([text("cat and cat")]));
    setFind(e, "cat", PLAIN_FIND);
    expect(findStateOf(e.state).current).toBe(0);

    expect(replaceCurrent(e, "tiger")).toBe(true);
    expect(e.getText()).toBe("tiger and cat");
    const after = findStateOf(e.state);
    expect(after.matches).toHaveLength(1);
    expect(e.state.doc.textBetween(after.matches[0]!.from, after.matches[0]!.to)).toBe("cat");
    expect(after.current).toBe(0);

    expect(replaceCurrent(e, "tiger")).toBe(true);
    expect(e.getText()).toBe("tiger and tiger");
    e.commands.undo();
    expect(e.getText()).toBe("tiger and cat");
    e.commands.undo();
    expect(e.getText()).toBe("cat and cat");
  });

  it("never removes a chip with a regular expression's .", () => {
    const e = open(doc([ACME, text("ab")]));
    setFind(e, ".", regex);
    expect(findStateOf(e.state).matches).toHaveLength(2);
    expect(replaceCurrent(e, "")).toBe(true);
    expect(replaceCurrent(e, "")).toBe(true);
    expect(firstParagraph(e)).toEqual([ACME]);
  });
});

describe("startingQuery", () => {
  it("is the selected words within one paragraph", () => {
    const e = open(doc([text("Notice of breach")], [text("Second line")]));
    e.commands.setTextSelection({ from: 11, to: 17 });
    expect(startingQuery(e)).toBe("breach");
  });

  it("is not Select all's text: ⌘A then ⌘F starts empty", () => {
    const e = open(doc([text("Line one")], [text("Line two")]));
    e.commands.selectAll();
    expect(startingQuery(e)).toBe("");
    // Nor a selection from one paragraph into the next.
    e.commands.setTextSelection({ from: 2, to: 14 });
    expect(startingQuery(e)).toBe("");
  });

  it("is the last plain query when nothing is selected, never a regular expression", () => {
    const e = open(doc([text("cat and cot")]));
    setFind(e, "cat", PLAIN_FIND);
    endFind(e, { select: false });
    expect(startingQuery(e)).toBe("cat");

    setFind(e, "c.t", regex);
    expect(findStateOf(e.state).matches).toHaveLength(2);
    endFind(e, { select: false });
    expect(startingQuery(e)).toBe("");
  });
});

describe("ending find", () => {
  it("goes back to plain text: Match case and regular expressions end with the dialog", () => {
    const e = open(doc([text("Breach, breach")]));
    setFind(e, "breach", { matchCase: true, regex: false });
    expect(findStateOf(e.state).matches).toHaveLength(1);
    endFind(e, { select: true });
    const ended = findStateOf(e.state);
    expect(ended.active).toBe(false);
    expect(ended.options).toEqual(PLAIN_FIND);
    expect(ended.query).toBe("breach");
    // The match it ended on is selected.
    expect(e.state.doc.textBetween(e.state.selection.from, e.state.selection.to)).toBe("breach");
  });
});

describe("the count", () => {
  it("says + when the search was cut short, and not otherwise", () => {
    const e = open(doc([text("cat cat")]));
    setFind(e, "cat", PLAIN_FIND);
    const find = findStateOf(e.state);
    expect(statusOf(find)).toBe("1 of 2");
    expect(statusOf({ ...find, cut: true })).toBe("1 of 2+");
    expect(statusOf({ ...find, invalid: true })).toBe("Invalid expression");
  });
});
