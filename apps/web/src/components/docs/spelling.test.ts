// @vitest-environment jsdom
import { spellKey } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Spelling,
  forgetMiss,
  refreshSpelling,
  replaceMiss,
  showMiss,
  spellingMisses,
  spellingSettled,
  type SpellChecker,
  type SpellingHost,
} from "./extensions/spelling";
import type { SpellerChange } from "./speller";

/*
 * Spelling's underlines on a real editor, with a stand-in for the worker: misspellings underlined when
 * the page is idle, never as marks; code left alone; the word being typed left until the caret leaves
 * it; a suggestion as one undo step; Ignore and the firm's dictionary taking a word's underlines away;
 * and nothing at all while spelling is off.
 */

/** The worker's answers, a moment after each question, for these misspelled words. */
class FakeChecker implements SpellChecker {
  readonly wrong = new Set(["teh", "indemnfy", "Okafr", "recieve"]);
  readonly known = new Map<string, boolean>();
  readonly asked: string[][] = [];
  private readonly listeners = new Set<(change: SpellerChange) => void>();

  isWrong(word: string) {
    return this.known.get(word);
  }
  ask(words: Iterable<string>) {
    const list = [...words];
    this.asked.push(list);
    queueMicrotask(() => {
      for (const w of list) this.known.set(w, this.wrong.has(w));
      this.emit({ checked: true });
    });
  }
  subscribe(listener: (change: SpellerChange) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(change: SpellerChange) {
    for (const l of this.listeners) l(change);
  }
}

const paragraph = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const text = (value: string, ...marks: string[]): JSONContent => ({
  type: "text",
  text: value,
  ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });

let editor: Editor | null = null;
let checker: FakeChecker;
let on: boolean;
const ignored = new Set<string>();
const openMenu = vi.fn();

function open(content: JSONContent): Editor {
  checker = new FakeChecker();
  on = true;
  ignored.clear();
  openMenu.mockReset();
  const host: SpellingHost = {
    get checker() {
      return checker;
    },
    isIgnored: (word) => ignored.has(spellKey(word)),
    openMenu,
  };
  editor = new Editor({
    extensions: [StarterKit, Spelling.configure({ host: () => (on ? host : null) })],
    content,
  });
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = null;
});

const words = (e: Editor) => spellingMisses(e.state).map((m) => m.word);
const settle = (e: Editor) => vi.waitFor(() => expect(spellingSettled(e.state)).toBe(true));

describe("spelling's underlines", () => {
  it("come when the page is idle, as decorations over the misspelled words", async () => {
    const e = open(doc(paragraph(text("The Licensor shall indemnfy teh client."))));
    expect(words(e)).toEqual([]);
    await settle(e);
    const misses = spellingMisses(e.state);
    expect(misses.map((m) => [m.word, e.state.doc.textBetween(m.from, m.to)])).toEqual([
      ["indemnfy", "indemnfy"],
      ["teh", "teh"],
    ]);
    expect(e.view.dom.querySelectorAll("[data-spell]")).toHaveLength(2);
    // Never in the document: no mark, nothing saved.
    expect(JSON.stringify(e.getJSON())).not.toContain("spell");
    // The browser's own checker is off.
    expect(e.view.dom.getAttribute("spellcheck")).toBe("false");
  });

  it("ask the checker only about words it doesn't know yet", async () => {
    const e = open(doc(paragraph(text("teh client"))));
    await settle(e);
    const before = checker.asked.length;
    e.commands.insertContentAt(e.state.doc.content.size - 1, " notice ");
    await settle(e);
    expect(checker.asked.slice(before).flat()).toEqual(["notice"]);
  });

  it("leave code blocks and code alone", async () => {
    const e = open(
      doc(
        { type: "codeBlock", content: [text("teh indemnfy")] },
        paragraph(text("run "), text("teh", "code"), text(" recieve")),
      ),
    );
    await settle(e);
    expect(words(e)).toEqual(["recieve"]);
  });

  it("wait for the caret to leave the word being typed", async () => {
    const e = open(doc(paragraph(text("The client"))));
    await settle(e);
    e.view.dispatch(e.state.tr.setSelection(TextSelection.atEnd(e.state.doc)));
    e.view.dispatch(e.state.tr.insertText(" recieve"));
    await settle(e);
    expect(words(e)).toEqual([]);
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, 1)));
    await settle(e);
    expect(words(e)).toEqual(["recieve"]);
  });

  it("underline a word once a space ends it", async () => {
    const e = open(doc(paragraph(text("The client"))));
    await settle(e);
    e.view.dispatch(e.state.tr.setSelection(TextSelection.atEnd(e.state.doc)));
    e.view.dispatch(e.state.tr.insertText(" teh"));
    e.view.dispatch(e.state.tr.insertText(" "));
    await settle(e);
    expect(words(e)).toEqual(["teh"]);
  });

  it("follow the text, and stay on a word that's only typed beside", async () => {
    const e = open(doc(paragraph(text("teh client"))));
    await settle(e);
    e.view.dispatch(e.state.tr.insertText("Dear ", 1));
    const [hit] = spellingMisses(e.state);
    expect(e.state.doc.textBetween(hit!.from, hit!.to)).toBe("teh");
    e.view.dispatch(e.state.tr.insertText("x", hit!.from + 1));
    expect(words(e)).toEqual([]);
  });

  it("take a suggestion as one undo step, keeping the word's marks", async () => {
    const e = open(doc(paragraph(text("We "), text("recieve", "bold"), text(" it."))));
    await settle(e);
    const [hit] = spellingMisses(e.state);
    expect(replaceMiss(e.view, hit!, "receive")).toBe(true);
    expect(e.getText()).toBe("We receive it.");
    expect(e.state.doc.nodeAt(hit!.from)?.marks.map((m) => m.type.name)).toEqual(["bold"]);
    await settle(e);
    expect(words(e)).toEqual([]);
    e.commands.undo();
    expect(e.getText()).toBe("We recieve it.");
    // A stale menu changes nothing.
    expect(replaceMiss(e.view, { ...hit!, word: "other" }, "receive")).toBe(false);
  });

  it("go from every copy of a word that's ignored or added to the firm's dictionary", async () => {
    const e = open(doc(paragraph(text("teh Okafr and teh"))));
    await settle(e);
    ignored.add("teh");
    forgetMiss(e.view, "Teh");
    expect(words(e)).toEqual(["Okafr"]);
    // The checker hears the firm's new word: its underlines go too.
    checker.wrong.delete("Okafr");
    checker.known.delete("Okafr");
    checker.emit({ forget: spellKey("Okafr") });
    expect(words(e)).toEqual([]);
    // Checked again from the start, the ignored word stays without a line.
    refreshSpelling(e.view);
    await settle(e);
    expect(words(e)).toEqual([]);
  });

  it("all go while spelling is off, and come back when it's on", async () => {
    const e = open(doc(paragraph(text("teh client"))));
    await settle(e);
    on = false;
    refreshSpelling(e.view);
    await settle(e);
    expect(words(e)).toEqual([]);
    e.view.dispatch(e.state.tr.insertText(" recieve "));
    await settle(e);
    expect(words(e)).toEqual([]);
    on = true;
    refreshSpelling(e.view);
    await settle(e);
    expect(words(e).sort()).toEqual(["recieve", "teh"]);
  });

  it("open the word's menu on a click, not on a double click's second or elsewhere", async () => {
    const e = open(doc(paragraph(text("The teh client"))));
    await settle(e);
    const [hit] = spellingMisses(e.state);
    // As a browser does: the button goes down, then the click. ProseMirror's own mousedown finds no place
    // without a layout and does nothing.
    document.elementFromPoint ??= () => null;
    const click = (target: Element, detail = 1) => {
      const init = {
        button: 0,
        detail,
        bubbles: true,
        cancelable: true,
        clientX: 5000,
        clientY: 5000,
      };
      target.dispatchEvent(new MouseEvent("mousedown", init));
      target.dispatchEvent(new MouseEvent("mouseup", init));
      target.dispatchEvent(new MouseEvent("click", init));
    };
    const underlined = e.view.dom.querySelector("[data-spell]")!;
    expect(underlined.textContent).toBe("teh");
    click(underlined);
    expect(openMenu).toHaveBeenCalledWith({ from: hit!.from, to: hit!.to, word: "teh" });
    openMenu.mockClear();
    click(underlined, 2);
    click(e.view.dom.querySelector("p")!);
    expect(openMenu).not.toHaveBeenCalled();
  });

  it("keep a word's line, and its element, when its block is checked again", async () => {
    const e = open(doc(paragraph(text("The teh client"))));
    await settle(e);
    const before = e.view.dom.querySelector("[data-spell]");
    expect(before?.textContent).toBe("teh");
    // Typing at the end of the paragraph makes it checked again.
    e.view.dispatch(e.state.tr.insertText("s", e.state.doc.content.size - 1));
    await settle(e);
    expect(e.state.doc.textContent).toBe("The teh clients");
    expect(e.view.dom.querySelector("[data-spell]")).toBe(before);
  });

  it("tint the one the Spell check card is on", async () => {
    const e = open(doc(paragraph(text("teh and recieve"))));
    await settle(e);
    const [, second] = spellingMisses(e.state);
    showMiss(e.view, { from: second!.from, to: second!.to });
    expect(e.view.dom.querySelector("[data-spell-current]")?.textContent).toBe("recieve");
    showMiss(e.view, null);
    expect(e.view.dom.querySelector("[data-spell-current]")).toBeNull();
  });
});
