// @vitest-environment jsdom
import { doc, footnote, para, type DocJSON } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import { undo } from "@tiptap/pm/history";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { isEnabled, runCommand, type DocUi } from "./commands";
import { DOC_EXTENSIONS } from "./doc-body";
import { footnotesOf, textOf } from "./extensions/footnote";
import { changesOnlyNote, NoteDesk } from "./footnote-editor";

/*
 * A footnote edited in place: what's typed in its editor goes into the note in the text's document, as steps of its
 * one history; an undo there comes back to the note's editor; the reference moving or going is followed; Escape and
 * the note's number go back to just after the reference; and ⌘⌥F puts a note in and opens it in the same task.
 */

beforeAll(() => {
  globalThis.ClipboardEvent ??= class extends Event {} as unknown as typeof ClipboardEvent;
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  Element.prototype.scrollIntoView ??= () => undefined;
});

const made: { editor: Editor; desk: NoteDesk; sheet: HTMLElement }[] = [];
function open(content: DocJSON) {
  const sheet = document.createElement("div");
  sheet.dataset.docSheet = "";
  document.body.append(sheet);
  const host = document.createElement("div");
  sheet.append(host);
  const editor = new Editor({
    element: host,
    extensions: DOC_EXTENSIONS,
    content: content as JSONContent,
  });
  const desk = new NoteDesk();
  const ui = {
    nestedEditor: () => desk.editor(),
    nestedOnly: (tr: Transaction) => {
      const pos = desk.editing();
      return pos !== null && changesOnlyNote(tr, pos);
    },
    leaveNested: () => {
      desk.close();
      editor.view.focus();
    },
    openNote: (pos: number) => desk.open(editor, pos),
    openSpellCheck: () => {},
    openFirmDictionary: () => {},
    spelling: () => null,
    addComment: () => {},
    openComments: () => {},
    canComment: () => true,
    mode: () => "editing",
    setMode: () => undefined,
    reviewSuggestions: () => undefined,
    phone: () => false,
    author: () => null,
    openVersions: () => {},
    nameVersion: () => {},
    toggleAssistant: null,
    rewriteSelection: null,
    askSelection: null,
    helpMeWrite: null,
    draftWithAi: null,
    proofread: null,
    fillBlanks: null,
    translate: null,
    clipboardRefused: () => undefined,
  } as unknown as DocUi;
  desk.configure({ ui, zoom: 1 });
  made.push({ editor, desk, sheet });
  return { editor, desk, ui, sheet };
}
afterEach(() => {
  for (const { editor, desk, sheet } of made.splice(0)) {
    desk.destroy();
    editor.destroy();
    sheet.remove();
  }
});

const notes = (e: Editor) => footnotesOf(e.state).map((n) => n.node.textContent);
/** The first paragraph's own text, its notes left out. */
const firstText = (e: Editor) => {
  const p = e.state.doc.firstChild!;
  return textOf(p, 0, p.content.size);
};
const typeIn = (e: Editor, text: string) => {
  const { state, view } = e;
  view.dispatch(state.tr.insertText(text));
};

describe("a footnote edited in place", () => {
  it("puts what's typed into the note in the document, and an undo there back into its editor", () => {
    const { editor, desk, ui } = open(doc(para("Claim", footnote("Note"), ".")));
    const pos = footnotesOf(editor.state)[0]!.pos;
    expect(desk.open(editor, pos)).toBe(true);
    const note = desk.editor()!;
    expect(note.getText()).toBe("Note");
    // The keyboard is there at once, the caret at the note's end.
    expect(note.view.hasFocus() || document.activeElement === note.view.dom).toBe(true);
    expect(note.state.selection.from).toBe(note.state.doc.content.size - 1);
    typeIn(note, " text");
    expect(notes(editor)).toEqual(["Note text"]);
    // The text's own: nothing in it changed but the note.
    expect(firstText(editor)).toBe("Claim.");

    // An undo that changes only the open note stays in it.
    expect(runCommand("undo", editor, ui)).toBe(true);
    expect(notes(editor)).toEqual(["Note"]);
    expect(desk.editor()?.getText()).toBe("Note");
    expect(desk.editing()).toBe(pos);
  });

  it("keeps a note's bold and line breaks both ways", () => {
    const { editor, desk } = open(doc(para("Claim", footnote("Note"))));
    desk.open(editor, footnotesOf(editor.state)[0]!.pos);
    const note = desk.editor()!;
    note.chain().setTextSelection({ from: 1, to: 5 }).toggleBold().run();
    note.chain().setTextSelection(5).setHardBreak().insertContent("Next").run();
    const node = footnotesOf(editor.state)[0]!.node;
    expect(node.firstChild!.marks.map((m) => m.type.name)).toEqual(["bold"]);
    expect(node.child(1).type.name).toBe("hardBreak");
    expect(node.textContent).toBe("NoteNext");
  });

  it("follows its reference when text is typed before it, and closes when the reference goes", () => {
    const { editor, desk } = open(doc(para("Claim", footnote("Note"), ".")));
    const pos = footnotesOf(editor.state)[0]!.pos;
    desk.open(editor, pos);
    editor.view.dispatch(editor.state.tr.insertText("Big ", 1));
    expect(desk.editing()).toBe(pos + 4);
    typeIn(desk.editor()!, "!");
    expect(notes(editor)).toEqual(["Note!"]);
    editor.view.dispatch(editor.state.tr.delete(pos + 4, pos + 4 + footnotesOf(editor.state)[0]!.node.nodeSize));
    expect(desk.editing()).toBeNull();
    expect(document.querySelector("[data-note-editor]")).toBeNull();
  });

  it("an undo that changes the text leaves the note for the text", () => {
    const { editor, desk, ui } = open(doc(para("Claim", footnote("Note"), ".")));
    // Typed in the text, then in the note: two steps.
    editor.view.dispatch(editor.state.tr.insertText(" More", editor.state.doc.firstChild!.nodeSize - 1));
    editor.view.dispatch(editor.state.tr.setMeta("addToHistory", true));
    const pos = footnotesOf(editor.state)[0]!.pos;
    desk.open(editor, pos);
    typeIn(desk.editor()!, " text");
    runCommand("undo", editor, ui);
    expect(notes(editor)).toEqual(["Note"]);
    expect(desk.editing()).toBe(pos);
    runCommand("undo", editor, ui);
    expect(desk.editing()).toBeNull();
    expect(firstText(editor)).toBe("Claim.");
  });

  it("goes back to just after the reference on Escape", () => {
    const { editor, desk } = open(doc(para("Claim", footnote("Note"), ".")));
    const at = footnotesOf(editor.state)[0]!;
    desk.open(editor, at.pos);
    const box = document.querySelector<HTMLElement>("[data-note-editor]")!;
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(desk.editing()).toBeNull();
    expect(editor.state.selection).toBeInstanceOf(TextSelection);
    expect(editor.state.selection.from).toBe(at.pos + at.node.nodeSize);
  });

  it("goes back to the reference from the note's number", () => {
    const { editor, desk } = open(doc(para("Claim", footnote("Note"), ".")));
    const at = footnotesOf(editor.state)[0]!;
    desk.open(editor, at.pos);
    const back = document.querySelector<HTMLButtonElement>("[data-note-back]")!;
    expect(back.textContent).toBe("1");
    expect(back.getAttribute("aria-label")).toBe("Back to footnote 1 in the text");
    back.click();
    expect(desk.editing()).toBeNull();
    expect(editor.state.selection.from).toBe(at.pos + at.node.nodeSize);
  });

  it("⌘⌥F puts a note in after the selection and opens it at once", () => {
    const { editor, desk, ui } = open(doc(para("The fee is due.")));
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 5, 8)),
    );
    expect(runCommand("footnote", editor, ui)).toBe(true);
    expect(notes(editor)).toEqual([""]);
    const note = desk.editor()!;
    expect(note).not.toBeNull();
    typeIn(note, "Fee schedule.");
    expect(notes(editor)).toEqual(["Fee schedule."]);
    // After "fee", not over it.
    expect(firstText(editor)).toBe("The fee is due.");
    expect(footnotesOf(editor.state)[0]!.pos).toBe(8);
  });

  it("isn't offered inside a note or a header: a note can't hold one", () => {
    const { editor, desk, ui } = open(doc(para("Claim", footnote("Note"))));
    desk.open(editor, footnotesOf(editor.state)[0]!.pos);
    expect(runCommand("footnote", editor, ui)).toBe(false);
    expect(notes(editor)).toEqual(["Note"]);
  });

  it("only shows a note in text that can't be edited", () => {
    const { editor, desk } = open(doc(para("Claim", footnote("Note"))));
    editor.setEditable(false);
    expect(desk.open(editor, footnotesOf(editor.state)[0]!.pos)).toBe(true);
    expect(desk.editor()).toBeNull();
  });

  it("takes nothing from an open note once the text can't be edited", () => {
    const { editor, desk } = open(doc(para("Claim", footnote("Note"))));
    expect(desk.open(editor, footnotesOf(editor.state)[0]!.pos)).toBe(true);
    const note = desk.editor()!;
    editor.setEditable(false);
    typeIn(note, " more");
    expect(notes(editor)).toEqual(["Note"]);
  });

  it("offers no alignment or page count in a note, and running them does nothing", () => {
    const { editor, desk, ui } = open(doc(para("Claim", footnote("Note"))));
    expect(desk.open(editor, footnotesOf(editor.state)[0]!.pos)).toBe(true);
    expect(isEnabled("align.center", editor, ui)).toBe(false);
    expect(isEnabled("page_count", editor, ui)).toBe(false);
    expect(runCommand("align.center", editor, ui)).toBe(false);
    expect(runCommand("page_count", editor, ui)).toBe(false);
    expect(notes(editor)).toEqual(["Note"]);
  });
});

describe("changesOnlyNote", () => {
  it("is true for steps inside the note and false for any outside it", () => {
    const { editor } = open(doc(para("Claim", footnote("Note"), ".")));
    const at = footnotesOf(editor.state)[0]!;
    const inside = editor.state.tr.insertText("!", at.pos + 1 + 4);
    expect(changesOnlyNote(inside, at.pos)).toBe(true);
    const outside = editor.state.tr.insertText("!", 1);
    expect(changesOnlyNote(outside, at.pos)).toBe(false);
    const both = editor.state.tr.insertText("!", at.pos + 2).insertText("?", 1);
    expect(changesOnlyNote(both, at.pos)).toBe(false);
    // A document setting maps no positions, but it isn't the note's.
    const setting = editor.state.tr.setDocAttribute("header", "Draft");
    expect(changesOnlyNote(setting, at.pos)).toBe(false);
    void undo;
  });
});
