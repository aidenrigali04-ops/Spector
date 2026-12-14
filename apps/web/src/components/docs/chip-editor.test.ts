// @vitest-environment jsdom
import { Editor, type JSONContent } from "@tiptap/core";
import { Slice } from "@tiptap/pm/model";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import type { Trigger } from "@tiptap/suggestion";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChipAttrs } from "./chips";
import { DocChips, findChipQuery, insertChip, setChipDate } from "./extensions/mention";

/*
 * Smart chips on a real editor (Task 12): where the @ menu's query is, putting a chip in as one undo
 * step, a date chip's new date as its own undo step, Backspace taking a chip out whole, Enter opening a
 * selected chip (in read-only text, the chip Tab reached), and copy and paste: a chip stays a chip
 * between Docs documents, is its label anywhere else, and anything that isn't a chip we'd make reads as
 * text.
 */

const ACME: ChipAttrs = { kind: "client", id: "c1", label: "Acme Holdings", date: null };
const DUE: ChipAttrs = { kind: "date", id: null, label: "Dec 13, 2026", date: "2026-12-13" };
const chip = (attrs: ChipAttrs): JSONContent => ({ type: "mention", attrs: { ...attrs } });
const text = (value: string): JSONContent => ({ type: "text", text: value });
const doc = (...content: JSONContent[]): JSONContent => ({
  type: "doc",
  content: [{ type: "paragraph", content }],
});

let editor: Editor | null = null;
const onOpen = vi.fn();
function open(content: JSONContent): Editor {
  editor = new Editor({
    extensions: [StarterKit, DocChips({ onOpen, items: () => [], render: () => ({}) })],
    content,
  });
  return editor;
}
afterEach(() => {
  editor?.destroy();
  editor = null;
  onOpen.mockReset();
});

const firstParagraph = (e: Editor) => e.getJSON().content?.[0]?.content;
/** Where the @ menu would be with the caret at `pos`. */
const queryAt = (e: Editor, pos: number) =>
  findChipQuery({ $position: e.state.doc.resolve(pos) } as Trigger);
const caretAtEnd = (e: Editor) => e.commands.setTextSelection(e.state.doc.content.size - 1);
/** Pastes HTML as the browser does (jsdom has no ClipboardEvent). */
const paste = (e: Editor, html: string) =>
  e.view.pasteHTML(html, new Event("paste") as ClipboardEvent);

describe("the @ menu's query", () => {
  it("runs from the @ to the caret, spaces and all", () => {
    const e = open(doc(text("Call @Sam Re")));
    expect(queryAt(e, 13)).toEqual({
      range: { from: 6, to: 13 },
      query: "Sam Re",
      text: "@Sam Re",
    });
  });

  it("opens after a chip or a space, never right after a letter, digit or an email's characters", () => {
    expect(queryAt(open(doc(chip(ACME), text("@ac"))), 5)).toMatchObject({ query: "ac" });
    editor?.destroy();
    expect(queryAt(open(doc(text("sam@firm"))), 9)).toBeNull();
    editor?.destroy();
    expect(queryAt(open(doc(text("x.@a"))), 5)).toBeNull();
  });

  it("closes past 40 characters", () => {
    const e = open(doc(text(`@${"a".repeat(41)}`)));
    expect(queryAt(e, 43)).toBeNull();
    expect(queryAt(e, 42)).toMatchObject({ query: "a".repeat(40) });
  });
});

describe("putting a chip in", () => {
  it("replaces what was typed from the @ with the chip and a space, as one undo step", () => {
    const e = open(doc(text("Bill ")));
    caretAtEnd(e);
    e.commands.insertContent("@acm");
    const match = queryAt(e, e.state.selection.from)!;
    expect(insertChip(e, match.range, ACME)).toBe(true);
    expect(firstParagraph(e)).toEqual([text("Bill "), chip(ACME), text(" ")]);
    expect(e.getText()).toBe("Bill Acme Holdings ");
    e.commands.undo();
    expect(e.getText()).toBe("Bill @acm");
  });

  it("keeps the space already after the query rather than adding another", () => {
    const e = open(doc(text("Bill @acm today")));
    expect(insertChip(e, { from: 6, to: 10 }, ACME)).toBe(true);
    expect(firstParagraph(e)).toEqual([text("Bill "), chip(ACME), text(" today")]);
  });
});

describe("a date chip's date", () => {
  it("changes its label with it, as an undo step of its own", () => {
    const e = open(doc(text("Due "), chip(DUE)));
    caretAtEnd(e);
    e.commands.insertContent(" x");
    expect(setChipDate(e, 5, "2026-12-20")).toBe(true);
    expect(firstParagraph(e)?.[1]).toEqual(
      chip({ ...DUE, date: "2026-12-20", label: "Dec 20, 2026" }),
    );
    // The caret is after it, so the text goes on from it and typing never replaces it.
    expect(e.state.selection).toBeInstanceOf(TextSelection);
    expect(e.state.selection.from).toBe(6);
    e.commands.undo();
    expect(firstParagraph(e)).toEqual([text("Due "), chip(DUE), text(" x")]);
  });

  it("changes nothing that isn't a date chip, nor to a date that doesn't exist", () => {
    const e = open(doc(chip(ACME), text(" "), chip(DUE)));
    expect(setChipDate(e, 1, "2026-12-20")).toBe(false);
    expect(setChipDate(e, 3, "2026-02-30")).toBe(false);
    e.setEditable(false);
    expect(setChipDate(e, 3, "2026-12-20")).toBe(false);
    expect(firstParagraph(e)).toEqual([chip(ACME), text(" "), chip(DUE)]);
  });
});

describe("keys on a chip", () => {
  it("Backspace after a chip takes it out whole", () => {
    const e = open(doc(text("To "), chip(ACME)));
    caretAtEnd(e);
    e.commands.keyboardShortcut("Backspace");
    expect(e.getText()).toBe("To ");
    expect(e.getJSON().content?.[0]?.content).toEqual([text("To ")]);
  });

  it("Enter on a selected chip opens it, and is text's Enter otherwise", () => {
    const e = open(doc(text("To "), chip(ACME)));
    e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, 4)));
    e.commands.keyboardShortcut("Enter");
    expect(onOpen).toHaveBeenCalledWith(ACME, 4, e);
    expect(e.getText()).toBe("To Acme Holdings");

    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, 2)));
    e.commands.keyboardShortcut("Enter");
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(e.getJSON().content).toHaveLength(2);
  });

  it("in read-only text, a chip takes the keyboard as a button, and Enter or Space on it opens it", () => {
    const e = open(doc(text("To "), chip(ACME)));
    const chips = () => [...e.view.dom.querySelectorAll<HTMLElement>('span[data-type="mention"]')];
    const enter = (target: HTMLElement, key = "Enter") =>
      target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    expect(chips()[0]!.hasAttribute("tabindex")).toBe(false);

    e.setEditable(false, false);
    expect(chips()[0]!.tabIndex).toBe(0);
    expect(chips()[0]!.getAttribute("role")).toBe("button");
    enter(chips()[0]!);
    expect(onOpen).toHaveBeenCalledWith(ACME, 4, e);
    // Enter on the text itself opens nothing.
    enter(e.view.dom);
    expect(onOpen).toHaveBeenCalledTimes(1);

    // Text replaced while read-only (a newer revision) keeps its chips reachable. A date chip opens
    // nothing in read-only text, so it isn't a button there.
    e.commands.setContent(doc(chip(DUE), text(" and "), chip(ACME)));
    expect(chips().map((c) => c.getAttribute("role"))).toEqual([null, "button"]);
    expect(chips()[0]!.hasAttribute("tabindex")).toBe(false);
    enter(chips()[1]!, " ");
    expect(onOpen).toHaveBeenLastCalledWith(ACME, 7, e);

    e.setEditable(true, false);
    expect(chips().some((c) => c.hasAttribute("tabindex") || c.hasAttribute("role"))).toBe(false);
  });
});

describe("copy and paste", () => {
  it("copies a chip as its label for other apps, and as a chip for a Docs document", () => {
    const from = open(doc(text("For "), chip(ACME), text(" by "), chip(DUE)));
    // Copying copies the selection.
    from.commands.setTextSelection({ from: 1, to: from.state.doc.content.size - 1 });
    const copied = from.view.serializeForClipboard(from.state.selection.content());
    expect(copied.text).toBe("For Acme Holdings by Dec 13, 2026");
    const html = copied.dom.innerHTML;
    from.destroy();

    const to = open(doc(text("x")));
    caretAtEnd(to);
    paste(to, html);
    expect(firstParagraph(to)).toEqual([text("xFor "), chip(ACME), text(" by "), chip(DUE)]);
  });

  it("reads anything that isn't a chip we'd make as its text", () => {
    const e = open(doc(text("x")));
    caretAtEnd(e);
    paste(
      e,
      '<p><span data-type="mention" data-kind="spaceship" data-id="1">Apollo</span> and ' +
        '<span data-type="mention" data-kind="date" data-date="2026-02-30">Feb 30</span></p>',
    );
    expect(firstParagraph(e)).toEqual([text("xApollo and Feb 30")]);
  });

  it("takes a pasted date chip's label from its date", () => {
    const e = open(doc(text("x")));
    caretAtEnd(e);
    paste(
      e,
      '<p><span data-type="mention" data-kind="date" data-date="2026-12-25" data-label="soon">soon</span></p>',
    );
    expect(firstParagraph(e)?.[1]).toEqual(
      chip({ kind: "date", id: null, label: "Dec 25, 2026", date: "2026-12-25" }),
    );
  });

  it("cuts and pastes a chip within a document as the same chip", () => {
    const e = open(doc(chip(ACME), text(" end")));
    const slice: Slice = e.state.doc.slice(1, 2);
    e.view.dispatch(e.state.tr.deleteRange(1, 2));
    caretAtEnd(e);
    e.view.dispatch(e.state.tr.replaceSelection(slice));
    expect(firstParagraph(e)).toEqual([text(" end"), chip(ACME)]);
  });
});
