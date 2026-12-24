// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chipOf, EMPTY_SENTENCE, flatText, OBJ, type Sentence } from "@/lib/smart/chips";
import { readFunction } from "@/lib/smart/functions";
import { buildNames, type NameEntry } from "@/lib/smart/names";
import { chipFor, readSentence } from "@/lib/smart/recognize";
import { docOf, PAUSE, posAt, QUOTED, sentenceOf, SmartEditor, type Caret, type EditorHooks, type Left } from "./editor";

/*
 * The chat box's editor on a real ProseMirror view: the sentence and the document are one thing, words turn into chips
 * as steps of their own, Backspace and Undo give the words back for good, and chips copy as Docs' own.
 */

const ENTRIES: NameEntry[] = [
  { kind: "person", id: "dana", name: "Dana Okafor", detail: "Owner", member: true, you: true },
  { kind: "person", id: "aiden", name: "Aiden Rigali", detail: "Primary contact" },
  { kind: "client", id: "bell", name: "Bellhaven Marine Supply Inc.", detail: null },
  { kind: "document", id: "lease", name: "Lease amendment: Pier 4 warehouse", detail: null, clientId: "bell" },
];
const NAMES = buildNames(ENTRIES);
const AIDEN = chipFor(ENTRIES[1]!);

const plain = (scan: string): Sentence => ({ scan, chips: [] });
const said = (e: SmartEditor) => flatText(e.sentence);
const labels = (e: SmartEditor) => e.sentence.chips.map(({ chip }) => chip.label);

let editor: SmartEditor | null = null;
let hooks: EditorHooks;
let last: { s: Sentence; caret: Caret } | null;

function open(start: Sentence = EMPTY_SENTENCE, over: Partial<EditorHooks> = {}, r: { caret?: { from: number; to: number }; left?: Left } = {}): SmartEditor {
  hooks = {
    read: (s, r) => readSentence(s, { names: NAMES, now: { date: "2026-12-23", time: "10:00" }, fn: readFunction(s), connected: [], shelves: null, about: {}, ...r }),
    onChange: (s, caret) => (last = { s, caret }),
    onPause: () => {},
    onKey: () => false,
    onPaste: () => false,
    onSpots: () => {},
    onOpen: () => {},
    onFocus: () => {},
    colleague: (id) => id === "dana",
    ...over,
  };
  const mount = document.createElement("div");
  document.body.append(mount);
  return (editor = new SmartEditor(mount, hooks, start, r));
}
/** The page was left and shown again: another editor, from what this one leaves. */
function comeBack(): SmartEditor {
  const [left, s] = [editor!.leave(), editor!.sentence];
  editor!.destroy();
  return open(s, {}, { left });
}
/** Types one letter at a time, as a person does. */
function type(text: string) {
  for (const ch of text) editor!.view.dispatch(editor!.view.state.tr.insertText(ch));
}
function press(key: string, over: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...over });
  editor!.view.dom.dispatchEvent(event);
  return event;
}
function paste(text: string, html = "", files: File[] = []) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { files, getData: (t: string) => (t === "text/html" ? html : text) } });
  editor!.view.dom.dispatchEvent(event);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  last = null;
});
afterEach(() => {
  editor?.destroy();
  editor = null;
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("the sentence and the document", () => {
  it("are the same thing, line by line and chip by chip", () => {
    const s: Sentence = { scan: `Email ${OBJ} today\n\nand ${OBJ}`, chips: [{ at: 6, chip: AIDEN }, { at: 19, chip: chipFor(ENTRIES[2]!, "Bellhaven") }] };
    expect(sentenceOf(docOf(s))).toEqual(s);
    expect(sentenceOf(docOf(EMPTY_SENTENCE))).toEqual(EMPTY_SENTENCE);
    const doc = docOf(s);
    expect(doc.nodeAt(posAt(s.scan, 6))?.attrs.label).toBe("Aiden Rigali");
    expect(doc.nodeAt(posAt(s.scan, 19))?.attrs.label).toBe("Bellhaven Marine Supply Inc.");
    expect(doc.textBetween(posAt(s.scan, 15), posAt(s.scan, 18))).toBe("and");
  });

  it("know which words were pasted, a paste of several lines as one stretch", () => {
    const scan = `Is this right?\nHello,\n\n${OBJ} called.\nTell ${OBJ}`;
    const s: Sentence = { scan, chips: [{ at: 23, chip: AIDEN }, { at: 38, chip: chipFor(ENTRIES[0]!) }], pasted: [{ from: 15, to: 32 }] };
    expect(sentenceOf(docOf(s))).toEqual(s);
    // Two of them, in one line.
    const two: Sentence = { scan: "one two three", chips: [], pasted: [{ from: 0, to: 3 }, { from: 8, to: 13 }] };
    expect(sentenceOf(docOf(two))).toEqual(two);
  });
});

describe("words into chips", () => {
  it("makes a chip once the word is finished, and says what is there after each change", () => {
    open();
    type("Email Aiden");
    expect(labels(editor!)).toEqual(["Email"]);
    type(" ");
    expect(labels(editor!)).toEqual(["Email"]);
    // "Aiden " may go on to "Aiden Rigali": a letter that isn't his settles it.
    type("a");
    expect(labels(editor!)).toEqual(["Email", "Aiden Rigali"]);
    expect(said(editor!)).toBe("Email Aiden Rigali a");
    expect(last!.s).toEqual(editor!.sentence);
    expect(last!.caret).toEqual({ from: 5, to: 5, chip: null });
  });

  it("finishes the word at the caret after a pause, and the caret stays after it", () => {
    open();
    type("Email Dana");
    vi.advanceTimersByTime(PAUSE - 1);
    expect(labels(editor!)).toEqual(["Email"]);
    vi.advanceTimersByTime(1);
    expect(labels(editor!)).toEqual(["Email", "Dana Okafor"]);
    type(" now");
    expect(said(editor!)).toBe("Email Dana Okafor now");
  });

  it("finishes everything when it's about to be sent", () => {
    open();
    type("Email Dana");
    expect(flatText(editor!.finish())).toBe("Email Dana Okafor");
  });

  it("gives the words back on Backspace, and leaves them alone after", () => {
    open();
    type("Email Dana");
    vi.advanceTimersByTime(PAUSE);
    press("Backspace");
    expect(said(editor!)).toBe("Email Dana");
    expect(labels(editor!)).toEqual(["Email"]);
    type(" and Dana now");
    vi.advanceTimersByTime(PAUSE);
    expect(labels(editor!)).toEqual(["Email"]);
  });

  it("selects a chip that was picked before Backspace removes it", () => {
    open({ scan: `Ask ${OBJ}`, chips: [{ at: 4, chip: AIDEN }] });
    press("Backspace");
    expect(editor!.caret.chip).toBe(4);
    press("Backspace");
    expect(editor!.sentence).toEqual(plain("Ask "));
  });

  it("takes a chip back with one Undo, before what was typed", () => {
    open();
    type("Email Dana");
    vi.advanceTimersByTime(PAUSE);
    type(" now");
    press("z", { ctrlKey: true });
    expect(said(editor!)).toBe("Email Dana Okafor");
    press("z", { ctrlKey: true });
    expect(said(editor!)).toBe("Email Dana");
    expect(labels(editor!)).toEqual(["Email"]);
    vi.advanceTimersByTime(PAUSE * 2);
    expect(labels(editor!)).toEqual(["Email"]);
    press("y", { ctrlKey: true });
    expect(labels(editor!)).toEqual(["Email", "Dana Okafor"]);
  });

  it("opens a chip that turned out to be somebody else", () => {
    open();
    type("Email Dana");
    vi.advanceTimersByTime(PAUSE);
    type(" Whitlock");
    expect(labels(editor!)).toEqual(["Email"]);
    expect(said(editor!)).toBe("Email Dana Whitlock");
  });

  it("leaves words alone while something is selected", () => {
    open(plain("Email Dana "));
    editor!.select(0, 5);
    vi.advanceTimersByTime(PAUSE);
    expect(labels(editor!)).toEqual([]);
  });
});

describe("changing the sentence", () => {
  it("puts a picked chip in place of what was typed, as one step", () => {
    open();
    type("Tell @ai");
    editor!.replace(5, 8, [AIDEN, " "]);
    expect(said(editor!)).toBe("Tell Aiden Rigali ");
    expect(editor!.caret).toEqual({ from: 7, to: 7, chip: null });
    press("z", { ctrlKey: true });
    expect(said(editor!)).toBe("Tell @ai");
  });

  it("starts over, with nothing to undo", () => {
    open();
    type("Email Dana now");
    editor!.reset(EMPTY_SENTENCE);
    expect(last!.s).toEqual(EMPTY_SENTENCE);
    press("z", { ctrlKey: true });
    expect(editor!.sentence).toEqual(EMPTY_SENTENCE);
  });

  it("starts over with the words that are only words, and still leaves them alone", () => {
    open();
    editor!.reset({ ...plain("Email Dana"), plain: ["dana"] });
    vi.advanceTimersByTime(PAUSE);
    expect(editor!.sentence.plain).toEqual(["dana"]);
    type(" now");
    vi.advanceTimersByTime(PAUSE);
    expect(labels(editor!)).toEqual(["Email"]);
    // Another sentence says nothing of them.
    editor!.reset(plain("Email Dana"));
    type(" now");
    expect(labels(editor!)).toEqual(["Email", "Dana Okafor"]);
    expect(editor!.sentence).not.toHaveProperty("plain");
  });

  it("writes words at the end, and leaves a caret that is anywhere else where it is", () => {
    open(plain("Email "));
    editor!.append("Dana");
    expect(editor!.sentence.scan).toBe(`${OBJ} Dana`);
    expect(editor!.caret).toEqual({ from: 6, to: 6, chip: null });
    editor!.select(1);
    editor!.append(" now");
    expect(said(editor!)).toBe("Email Dana Okafor now");
    expect(editor!.caret).toEqual({ from: 1, to: 1, chip: null });
  });

  it("breaks the line on Shift and Enter, and never on Enter alone", () => {
    open(plain("One"));
    press("Enter");
    expect(editor!.sentence.scan).toBe("One");
    press("Enter", { shiftKey: true });
    type("two");
    expect(editor!.sentence.scan).toBe("One\ntwo");
  });

  it("opens a selected chip on Enter, and a clicked one, with the caret left after it", () => {
    const onOpen = vi.fn();
    open({ scan: `Ask ${OBJ} now`, chips: [{ at: 4, chip: AIDEN }] }, { onOpen });
    editor!.view.dom.querySelector<HTMLElement>(".smart-chip")!.click();
    expect(onOpen).toHaveBeenLastCalledWith(4, "pointer");
    expect(editor!.caret).toEqual({ from: 5, to: 5, chip: null });
    press("Backspace");
    press("Enter");
    expect(onOpen).toHaveBeenLastCalledWith(4, "keyboard");
  });

  it("gives each key to the box first", () => {
    const onKey = vi.fn(() => true);
    open(plain("One"), { onKey });
    expect(press("Enter").defaultPrevented).toBe(true);
    expect(onKey).toHaveBeenCalledWith(expect.objectContaining({ key: "Enter" }), { from: 3, to: 3, chip: null });
  });
});

describe("paste and copy", () => {
  it("pastes words with their lines, whatever they looked like, and reads them", () => {
    open();
    paste("Call Dana today\r\n\r\nThen rest", "<h1>Call <b>Dana</b> today</h1><p>Then rest</p>");
    expect(editor!.sentence.scan).toBe(`Call ${OBJ} ${OBJ}\n\nThen rest`);
    expect(labels(editor!)).toEqual(["Dana Okafor", "Wed, Dec 23"]);
    // All of it one step.
    press("z", { ctrlKey: true });
    expect(editor!.sentence.scan).toBe("Call Dana today\n\nThen rest");
  });

  it("leaves names in a long paste as words: it is something to read", () => {
    open(plain("Answer this: "));
    paste(`Dana, ${"the shipment is late and the client wants to know why. ".repeat(4)}`);
    vi.advanceTimersByTime(PAUSE);
    expect(labels(editor!)).toEqual([]);
    type(" Tell Aiden now");
    expect(labels(editor!)).toEqual(["Aiden Rigali"]);
  });

  it("knows what was pasted from what is said around it, through Undo and back", () => {
    open(plain("Is this right? "));
    const mail = `Hello,\n\nMarcus called about the lease. ${"He would like an answer this week. ".repeat(6)}`.trim();
    paste(mail);
    const stretch = { from: 15, to: 15 + mail.length };
    expect(mail.length).toBeGreaterThan(QUOTED);
    expect(editor!.sentence.pasted).toEqual([stretch]);
    // What is typed after it is the person's own again.
    type(" Tell Aiden now");
    expect(editor!.sentence.pasted).toEqual([stretch]);
    expect(labels(editor!)).toEqual(["Aiden Rigali"]);
    for (let i = 0; i < 4; i++) press("z", { ctrlKey: true });
    // Undoing the chip said that "Aiden" is only a word; doing it all again takes that back.
    expect(editor!.sentence).toEqual({ ...plain("Is this right? "), plain: ["aiden"] });
    for (let i = 0; i < 4; i++) press("y", { ctrlKey: true });
    expect(editor!.sentence).toMatchObject({ pasted: [stretch], chips: [{ chip: { label: "Aiden Rigali" } }] });
    expect(editor!.sentence).not.toHaveProperty("plain");
    // Put right in the middle of it, it is still that text.
    editor!.select(20);
    type("x");
    expect(editor!.sentence.pasted).toEqual([{ from: 15, to: stretch.to + 1 }]);
  });

  it("a short paste is said, not quoted", () => {
    open();
    paste("Email Dana about the lease");
    expect(editor!.sentence).not.toHaveProperty("pasted");
  });

  it("a long paragraph said by voice still gets its chips, and they are part of it", () => {
    open();
    const spoken = `Email Dana now. ${"The shipment is late and the client wants to know why. ".repeat(4)}`.trim();
    paste(spoken);
    vi.advanceTimersByTime(PAUSE);
    expect(labels(editor!)).toEqual(["Email", "Dana Okafor"]);
    expect(editor!.sentence.pasted).toEqual([{ from: 0, to: editor!.sentence.scan.length }]);
    // Words given back are part of it too.
    editor!.select(3);
    press("Backspace");
    expect(labels(editor!)).toEqual(["Email"]);
    expect(editor!.sentence.pasted).toEqual([{ from: 0, to: editor!.sentence.scan.length }]);
  });

  it("knows a long paste with chips in it for one as well, and never what is only moved about", () => {
    const chip = '<span data-type="mention" data-kind="person" data-id="dana" data-label="Dana Okafor">Dana Okafor</span>';
    const rest = " called about the lease. ".repeat(10);
    open();
    paste(`Dana Okafor${rest}`, `<p>${chip}${rest}</p>`);
    expect(labels(editor!)).toContain("Dana Okafor");
    const { pasted, scan } = editor!.sentence;
    expect(pasted).toEqual([{ from: 0, to: scan.length }]);
  });

  it("hands the box a long brief or a file, and puts nothing in the text", () => {
    const onPaste = vi.fn(() => true);
    open(plain("Check"), { onPaste });
    const file = new File(["x"], "scan.png", { type: "image/png" });
    paste("", "", [file]);
    expect(onPaste).toHaveBeenLastCalledWith("", [file]);
    paste("a brief");
    expect(onPaste).toHaveBeenLastCalledWith("a brief", []);
    expect(editor!.sentence.scan).toBe("Check");
  });

  it("copies a chip as Docs' own, a contact as a name only, and reads both back", () => {
    open({ scan: `${OBJ} and ${OBJ}`, chips: [{ at: 0, chip: chipFor(ENTRIES[0]!) }, { at: 6, chip: AIDEN }] });
    editor!.select(0, 7);
    const { dom, text } = editor!.view.serializeForClipboard(editor!.view.state.selection.content());
    expect(text).toBe("Dana Okafor and Aiden Rigali");
    expect([...dom.querySelectorAll("[data-type=mention]")].map((el) => [el.getAttribute("data-kind"), el.getAttribute("data-id"), el.textContent])).toEqual([
      ["person", "dana", "Dana Okafor"],
      ["contact", "aiden", "Aiden Rigali"],
    ]);
    editor!.reset(EMPTY_SENTENCE);
    paste(text, dom.innerHTML);
    expect(editor!.sentence.chips.map(({ chip }) => [chip.kind, chip.id, chip.label])).toEqual([["person", "dana", "Dana Okafor"], ["person", "aiden", "Aiden Rigali"]]);
    editor!.reset(EMPTY_SENTENCE);
    paste("Mallory", '<p><span data-type="mention" data-kind="robot" data-id="x">Mallory</span></p>');
    expect(editor!.sentence).toEqual(plain("Mallory"));
  });
});

describe("leaving the page and coming back", () => {
  it("goes on as it was: the caret, the words that are only words, what was pasted, and Undo", () => {
    open();
    type("Email Dana");
    vi.advanceTimersByTime(PAUSE);
    press("Backspace");
    paste(` ${"the shipment is late. ".repeat(12)}`);
    editor!.select(3);
    const before = editor!.sentence;
    expect(before).toMatchObject({ plain: ["dana"], pasted: [expect.anything()] });
    comeBack();
    expect(editor!.sentence).toEqual(before);
    expect(editor!.caret).toEqual({ from: 3, to: 3, chip: null });
    vi.advanceTimersByTime(PAUSE);
    expect(labels(editor!)).toEqual(["Email"]);
    press("z", { ctrlKey: true });
    expect(said(editor!)).toBe("Email Dana");
  });

  it("takes nothing along that was only drawn", () => {
    open({ scan: `Ask ${OBJ}`, chips: [{ at: 4, chip: AIDEN }] });
    editor!.draw({ tones: [{ at: 4, tone: "open" }], query: null, tail: true });
    const tail = editor!.tail;
    comeBack();
    expect(editor!.view.dom.querySelector(".smart-chip")!.className).not.toContain("is-open");
    expect(editor!.view.dom.contains(tail)).toBe(false);
  });

  it("starts where the caret is said to be, and after the words when it isn't", () => {
    open(plain("Email Dana now"), {}, { caret: { from: 5, to: 10 } });
    expect(editor!.caret).toEqual({ from: 5, to: 10, chip: null });
    editor!.destroy();
    open(plain("Email Dana now"));
    expect(editor!.caret).toEqual({ from: 14, to: 14, chip: null });
  });
});

describe("what is drawn over it", () => {
  it("marks a chip and the words after an @, and stands something after the last word", () => {
    open({ scan: `Ask ${OBJ} @da`, chips: [{ at: 4, chip: chipOf({ kind: "app", id: "gmail", label: "Gmail" }) }] });
    editor!.draw({ tones: [{ at: 4, tone: "off" }, { at: 4, tone: "open" }, { at: 0, tone: "warn" }], query: { from: 6, to: 9 }, tail: true });
    expect(editor!.view.dom.querySelector(".smart-chip")!.className).toContain("is-off is-open");
    expect(editor!.view.dom.querySelector(".smart-query")!.textContent).toBe("@da");
    expect(editor!.view.dom.contains(editor!.tail)).toBe(true);
    // What stands there is drawn, not said.
    editor!.tail.textContent = "who?";
    expect(said(editor!)).toBe("Ask Gmail @da");
    editor!.draw({ tones: [], query: null, tail: false });
    expect(editor!.view.dom.contains(editor!.tail)).toBe(false);
  });

  it("tells the box where each chip's picture goes, once for a change", async () => {
    const onSpots = vi.fn();
    open({ scan: `${OBJ} ${OBJ}`, chips: [{ at: 0, chip: AIDEN }, { at: 2, chip: chipFor(ENTRIES[2]!) }] }, { onSpots });
    await Promise.resolve();
    expect(onSpots).toHaveBeenCalledOnce();
    expect(onSpots.mock.calls[0]![0].map((s: { chip: { label: string } }) => s.chip.label)).toEqual(["Aiden Rigali", "Bellhaven Marine Supply Inc."]);
    editor!.replace(0, 1, []);
    await Promise.resolve();
    expect(onSpots.mock.lastCall![0]).toHaveLength(1);
  });
});
