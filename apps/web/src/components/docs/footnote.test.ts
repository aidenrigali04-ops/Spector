// @vitest-environment jsdom
import { bold, countWords, doc, footnote, para, type DocJSON } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { AddMarkStep } from "@tiptap/pm/transform";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { applyLink, currentLink, isActive, runCommand, type DocUi } from "./commands";
import { DOC_EXTENSIONS } from "./doc-body";
import { FindHighlight, findStateOf, setFind, startingQuery } from "./extensions/find-highlight";
import {
  bodyState,
  canInsertFootnote,
  footnotesKey,
  footnotesOf,
  FROM_NOTE,
  insertFootnote,
} from "./extensions/footnote";
import { headerExtensions } from "./extensions/header-schema";
import { plainTextOf } from "./extensions/numbering";
import { replaceAll } from "./find-replace";
import { textIndex, toTextOffset } from "./text-index";
import { textOf } from "./word-count";

/*
 * Footnotes in the text, on the editor the page makes: the numbers follow the document and typing never works them
 * out again; nothing done to the text (formatting, a link, replace all) changes a note or counts its words; a note
 * goes where its reference goes, through cut, paste and undo, and is hard to delete by accident.
 */

const ui = { nestedEditor: () => null } as unknown as DocUi;

beforeAll(() => {
  // jsdom has neither; ProseMirror makes the first for a paste it's handed and asks the second where the caret is.
  globalThis.ClipboardEvent ??= class extends Event {} as unknown as typeof ClipboardEvent;
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
});

// Find with all the time it needs: a busy machine's pause past find's 50 ms would cut a search short.
const TEST_EXTENSIONS = [
  ...DOC_EXTENSIONS.filter((x) => x !== FindHighlight),
  FindHighlight.configure({ budgetMs: 60_000 }),
];

const open_: Editor[] = [];
function open(content: DocJSON): Editor {
  const editor = new Editor({ extensions: TEST_EXTENSIONS, content: content as JSONContent });
  open_.push(editor);
  return editor;
}
afterEach(() => {
  for (const editor of open_.splice(0)) editor.destroy();
});

const cells = (type: "tableHeader" | "tableCell", ...content: DocJSON[]): DocJSON => ({
  type: "tableRow",
  content: [{ type, content }],
});
/** The notes' own text, in order. */
const notes = (e: Editor) => footnotesOf(e.state).map((n) => n.node.textContent);
/** The numbers as drawn in the text, in order. */
const drawn = (e: Editor) =>
  [...e.view.dom.querySelectorAll<HTMLElement>("[data-footnote-ref]")].map((r) => [
    r.textContent,
    r.getAttribute("aria-label"),
  ]);
/** The text with each note as ^n, so a test can read where they are. */
const reads = (e: Editor) => {
  const lines: string[] = [];
  e.state.doc.descendants((node) => {
    if (!node.isTextblock) return true;
    let line = "";
    node.forEach((child) => {
      line += child.type.name === "footnote" ? `[${child.textContent}]` : child.textContent;
    });
    lines.push(line);
    return false;
  });
  return lines;
};
/** Where the first note's reference is. */
const ref = (e: Editor, i = 0) => footnotesOf(e.state)[i]!;
const select = (e: Editor, from: number, to = from) =>
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, from, to)));
const step = (e: Editor) => e.view.dispatch(closeHistory(e.state.tr));
const press = (e: Editor, key: string, init: KeyboardEventInit = {}) => {
  // ProseMirror's own deleting goes by the key's old code.
  const keyCode = key === "Backspace" ? 8 : 0;
  const event = new KeyboardEvent("keydown", {
    key,
    keyCode,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  e.view.dom.dispatchEvent(event);
  return event.defaultPrevented;
};
/** Types at the caret, as the browser tells ProseMirror: key, then the text (its typing rules run). */
function type(e: Editor, text: string) {
  for (const char of text) {
    press(e, char);
    const { from, to } = e.state.selection;
    const insert = () => e.state.tr.insertText(char, from, to);
    if (!e.view.someProp("handleTextInput", (f) => f(e.view, from, to, char, insert)))
      e.view.dispatch(insert());
  }
}

/** "The fee[See the fee schedule.] is due." with "fee" in the note in bold. */
const fee = () => para("The fee", footnote("See the ", bold("fee"), " schedule."), " is due.");

describe("a footnote's number", () => {
  it("is its place in the document, a table's cells included, and is said as Footnote n", () => {
    const e = open(
      doc(
        para("One", footnote("First.")),
        {
          type: "table",
          content: [
            cells("tableHeader", para("Head", footnote("In the header."))),
            cells("tableCell", para("Cell", footnote("In a cell."))),
          ],
        },
        para("Two", footnote("Last.")),
      ),
    );
    expect(notes(e)).toEqual(["First.", "In the header.", "In a cell.", "Last."]);
    expect(drawn(e)).toEqual([1, 2, 3, 4].map((n) => [String(n), `Footnote ${n}`]));
  });

  it("is worked out again only when a note comes or goes, never on typing or in a note", () => {
    const e = open(doc(para("One", footnote("First.")), para("Two", footnote("Second."))));
    const builds = () => footnotesKey.getState(e.state)!.builds;
    const start = builds();
    select(e, 1);
    type(e, "At the start ");
    const second = ref(e, 1);
    expect(second.node.textContent).toBe("Second.");
    expect(e.state.doc.nodeAt(second.pos)).toBe(second.node);
    e.view.dispatch(e.state.tr.insertText("A ", second.pos + 1).setMeta(FROM_NOTE, true));
    expect(notes(e)).toEqual(["First.", "A Second."]);
    expect(e.state.doc.nodeAt(ref(e, 1).pos)).toBe(ref(e, 1).node);
    e.chain().setTextSelection(3).toggleHeading({ level: 1 }).run();
    expect(builds()).toBe(start);

    select(e, 1);
    insertFootnote(e);
    expect(builds()).toBe(start + 1);
    expect(notes(e)).toEqual(["", "First.", "A Second."]);
    expect(drawn(e).map(([n]) => n)).toEqual(["1", "2", "3"]);
    e.commands.undo();
    expect(drawn(e).map(([n]) => n)).toEqual(["1", "2"]);
  });
});

describe("what's done to the text", () => {
  it("leaves a note as it was: bold on and off over it, its undo and its redo", () => {
    const e = open(doc(fee(), para("Next")));
    const note = ref(e).node.content;
    const same = () => ref(e).node.content.eq(note);
    const size = e.state.doc.firstChild!.nodeSize;
    select(e, 1, size - 1);
    step(e);
    expect(runCommand("bold", e, ui)).toBe(true);
    expect(same()).toBe(true);
    // All the text is bold, the note's own plain words aside: pressed again, it comes off.
    expect(isActive("bold", e, ui)).toBe(true);
    step(e);
    runCommand("bold", e, ui);
    expect(isActive("bold", e, ui)).toBe(false);
    expect(same()).toBe(true);
    for (const go of ["undo", "undo", "redo", "redo", "undo"] as const) {
      e.commands[go]();
      expect(same()).toBe(true);
    }
    const marked = () => e.state.doc.firstChild!.firstChild!.marks.length;
    expect(marked()).toBe(1);
    e.commands.undo();
    expect(marked()).toBe(0);
  });

  it("leaves it as it was through clear formatting, a style set to match, and a link", () => {
    const e = open(doc(para(bold("The fee"), footnote(bold("Bold.")), bold(" is due."))));
    const note = ref(e).node.content;
    const all = () => select(e, 1, e.state.doc.content.size - 1);
    all();
    runCommand("clear_formatting", e, ui);
    expect(ref(e).node.content.eq(note)).toBe(true);
    expect(e.state.doc.firstChild!.firstChild!.marks).toEqual([]);
    e.commands.undo();
    all();
    runCommand("style_update.normal", e, ui);
    expect(ref(e).node.content.eq(note)).toBe(true);

    all();
    expect(applyLink(e, { text: "The fee is due.", href: "example.com" })).toBe(true);
    expect(reads(e)).toEqual(["The fee[Bold.] is due."]);
    expect(ref(e).node.content.eq(note)).toBe(true);
    select(e, 3);
    expect(currentLink(e)).toMatchObject({ text: "The fee is due.", href: "https://example.com" });
    // New words for the link: the note stays, after them.
    expect(applyLink(e, { text: "The charge", href: "example.com" })).toBe(true);
    expect(reads(e)).toEqual(["The charge[Bold.]"]);
  });

  it("still changes a note when the change is the note's own, and undoes it", () => {
    const e = open(doc(fee()));
    const { pos, node } = ref(e);
    step(e);
    const mark = e.schema.marks.bold!.create();
    const { tr } = e.state;
    // The note's own steps, as its editor sends them: the words that aren't bold yet.
    node.forEach((child, offset) => {
      const from = pos + 1 + offset;
      if (!child.marks.length) tr.step(new AddMarkStep(from, from + child.nodeSize, mark));
    });
    e.view.dispatch(tr.setMeta(FROM_NOTE, true));
    expect(ref(e).node.childCount).toBe(1);
    select(e, 3);
    e.commands.undo();
    expect(ref(e).node.eq(node)).toBe(true);
    e.commands.redo();
    expect(ref(e).node.childCount).toBe(1);
  });

  it("never has the caret in a note, where what's typed wouldn't be seen: an undo leaves it after the reference", () => {
    const e = open(doc(fee()));
    const { pos, node } = ref(e);
    e.view.dispatch(e.state.tr.insertText("Also: ", pos + 1).setMeta(FROM_NOTE, true));
    select(e, 3);
    e.commands.undo();
    e.commands.redo();
    // The history puts it where its change was.
    expect(notes(e)).toEqual(["Also: See the fee schedule."]);
    expect(e.state.selection.from).toBe(pos + node.nodeSize + "Also: ".length);
    expect(e.state.selection.$from.parent.type.name).toBe("paragraph");
  });

  it("finds and replaces nothing in a note, and what's after one at the right place", () => {
    const e = open(doc(fee(), para("The fee again.")));
    setFind(e, "fee", { matchCase: false, regex: false });
    expect(findStateOf(e.state).matches).toHaveLength(2);
    replaceAll(e, "charge");
    expect(reads(e)).toEqual(["The charge[See the fee schedule.] is due.", "The charge again."]);
    const index = textIndex(e.state.doc);
    const due = ref(e).pos + ref(e).node.nodeSize + " is ".length;
    expect(index.text.slice(toTextOffset(index, due)!).startsWith("due.")).toBe(true);
    select(e, 1, due + 4);
    expect(startingQuery(e)).toBe("The charge is due.");
  });

  it("counts no words in a note", () => {
    const e = open(doc(fee()));
    const { doc: d } = e.state;
    expect(countWords(textOf(d, 0, d.content.size))).toMatchObject({ words: 4 });
    expect(bodyState(e.state).doc.textBetween(0, d.content.size)).toBe("The fee is due.");
  });

  it("makes links and bold of what's typed after a note, where it was typed", () => {
    const e = open(doc(para("Fee", footnote("A long enough note."), " ")));
    select(e, e.state.doc.content.size - 1);
    type(e, "example.com ");
    const link = e.state.doc.firstChild!.child(3);
    expect([link.text, link.marks.map((m) => m.type.name)]).toEqual(["example.com", ["link"]]);
    type(e, "**due**");
    expect(reads(e)).toEqual(["Fee[A long enough note.] example.com due"]);
    const last = e.state.doc.firstChild!.lastChild!;
    expect([last.text, last.marks.map((m) => m.type.name)]).toEqual(["due", ["bold"]]);
  });
});

describe("cut, copy and paste", () => {
  const passage = () =>
    doc(
      para("The fee", footnote("See ", bold("fee"), { type: "hardBreak" }, "line two"), " due."),
      para("End"),
    );

  it("carry the note, marks and line break with it, into another document", () => {
    const from = open(passage());
    select(from, 1, from.state.doc.firstChild!.nodeSize - 1);
    const { dom, text } = from.view.serializeForClipboard(from.state.selection.content());
    expect(text).toBe("The fee due.");
    expect(plainTextOf(from.state)).toBe("The fee due.");
    // Elsewhere (an email, Word) it's its number, raised.
    expect(dom.querySelector("sup")!.textContent).toBe("1");
    expect(dom.textContent).toBe("The fee1 due.");

    const into = open(doc(para("Other", footnote("Its own."), ".")));
    select(into, 1);
    into.view.pasteHTML(dom.innerHTML);
    expect(drawn(into).map(([n]) => n)).toEqual(["1", "2"]);
    expect(ref(into).node.content.eq(ref(from).node.content)).toBe(false); // Another schema's nodes.
    expect(ref(into).node.toJSON()).toEqual(ref(from).node.toJSON());
  });

  it("into a header leave the note out, its number with it", () => {
    const from = open(passage());
    from.commands.selectAll();
    const { dom } = from.view.serializeForClipboard(from.state.selection.content());
    const header = new Editor({
      extensions: headerExtensions({
        platform: "mac",
        run: () => false,
        refused: () => undefined,
      }),
    });
    open_.push(header);
    header.view.pasteHTML(dom.innerHTML);
    expect(header.getText({ blockSeparator: "|" })).toBe("The fee due.|End");
  });

  it("take in only what a note may hold from a crafted copy", () => {
    const e = open(doc(para("Here")));
    select(e, 5);
    const note =
      '<h1>Big</h1><a href="javascript:alert(1)">bad</a> <img src=x onerror=alert(1)><a href="https://example.com">good</a>';
    const sup = document.createElement("sup");
    sup.dataset.footnote = note;
    sup.textContent = "7";
    e.view.pasteHTML(sup.outerHTML);
    expect(notes(e)).toHaveLength(1);
    const json = JSON.stringify(ref(e).node.toJSON());
    expect(json).toContain("https://example.com");
    expect(json).not.toMatch(/javascript|img|heading/);
    // A raised 2 that's no note stays raised text.
    e.view.pasteHTML("<p>x<sup>2</sup></p>");
    expect(notes(e)).toHaveLength(1);
  });

  it("a cut takes it and one undo brings both back", () => {
    const e = open(passage());
    select(e, 5, e.state.doc.firstChild!.nodeSize - 1);
    step(e);
    e.commands.deleteSelection();
    expect(notes(e)).toEqual([]);
    e.commands.undo();
    expect(notes(e)).toEqual(["See feeline two"]);
    expect(drawn(e).map(([n]) => n)).toEqual(["1"]);
  });
});

describe("a note isn't lost by accident", () => {
  let e: Editor;
  beforeEach(() => {
    e = open(doc(para("The fee", footnote("See Exhibit B."), " is due."), para("End")));
  });

  it("Backspace after a reference selects it, and deletes it pressed again; one undo restores it", () => {
    const { pos, node } = ref(e);
    select(e, pos + node.nodeSize);
    step(e);
    expect(press(e, "Backspace")).toBe(true);
    expect(e.state.selection).toBeInstanceOf(NodeSelection);
    expect(notes(e)).toEqual(["See Exhibit B."]);
    press(e, "Backspace");
    expect(notes(e)).toEqual([]);
    e.commands.undo();
    expect(reads(e)[0]).toBe("The fee[See Exhibit B.] is due.");
    // Delete, from before it.
    select(e, pos);
    press(e, "Delete");
    expect(notes(e)).toEqual(["See Exhibit B."]);
    expect(e.state.selection.from).toBe(pos);
  });

  it("an empty note goes at once", () => {
    select(e, 4);
    insertFootnote(e);
    expect(notes(e)).toEqual(["", "See Exhibit B."]);
    // Typing after it, not in it: the caret is after the reference.
    const at = ref(e).pos + 2;
    expect(e.state.selection.from).toBe(at);
    // Left to the browser and ProseMirror, which delete the one node before the caret.
    expect(press(e, "Backspace")).toBe(true);
    expect(notes(e)).toEqual(["See Exhibit B."]);
  });

  it("typing with a reference selected goes after it", () => {
    const { pos, node } = ref(e);
    e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, pos)));
    type(e, "x");
    expect(reads(e)[0]).toBe("The fee[See Exhibit B.]x is due.");
    e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, pos)));
    e.view.pasteText("y");
    expect(reads(e)[0]).toBe("The fee[See Exhibit B.]yx is due.");
    expect(ref(e).node.eq(node)).toBe(true);
  });

  it("a passage with one isn't made code, which holds no notes", () => {
    select(e, 2);
    expect(e.commands.toggleCodeBlock()).toBe(false);
    expect(e.commands.setCodeBlock()).toBe(false);
    select(e, 1);
    type(e, "``` ");
    expect(notes(e)).toEqual(["See Exhibit B."]);
    // Without one it is, and a note can't go in it.
    select(e, e.state.doc.content.size - 1);
    expect(e.commands.setCodeBlock()).toBe(true);
    expect(canInsertFootnote(e.state)).toBe(false);
    expect(insertFootnote(e)).toBeNull();
  });
});

describe("Insert > Footnote", () => {
  it("puts an empty note after what's selected, which stays, as its own undo step", () => {
    const e = open(doc(para("The fee is due.")));
    select(e, 5, 8);
    const at = insertFootnote(e);
    expect(at).toBe(8);
    expect(reads(e)).toEqual(["The fee[] is due."]);
    expect(e.state.selection.from).toBe(10);
    e.view.dispatch(e.state.tr.insertText("Note", at! + 1).setMeta(FROM_NOTE, true));
    e.commands.undo();
    expect(reads(e)).toEqual(["The fee[] is due."]);
    e.commands.undo();
    expect(reads(e)).toEqual(["The fee is due."]);
  });
});
