// @vitest-environment jsdom
import { Editor, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { pasteClipboard, pastePlainClipboard } from "./clipboard";
import { PastePlain } from "./extensions/paste-plain";

/*
 * Paste without formatting (⌘⇧V, Edit > Paste without formatting): the clipboard's text as plain
 * paragraphs, with no marks (neither the copied text's nor the caret's), as one undo step. A paste
 * with formatting keeps it.
 */

const bold = (value: string): JSONContent => ({
  type: "text",
  text: value,
  marks: [{ type: "bold" }],
});

let editor: Editor | null = null;
beforeAll(() => {
  // jsdom has no ClipboardEvent; ProseMirror makes one for a paste it's handed.
  globalThis.ClipboardEvent ??= class extends Event {} as unknown as typeof ClipboardEvent;
});
afterEach(() => {
  editor?.destroy();
  editor = null;
  Reflect.deleteProperty(navigator, "clipboard");
  vi.unstubAllGlobals();
});

/** The browser's clipboard, as the menu reads it. */
const clipboard = (readText: () => Promise<string>) =>
  Object.defineProperty(navigator, "clipboard", { value: { readText }, configurable: true });

/** A document of one bold paragraph, the caret inside it after "Bold". */
function open(refused = () => {}): Editor {
  editor = new Editor({
    extensions: [StarterKit, PastePlain.configure({ platform: "mac", refused })],
    content: { type: "doc", content: [{ type: "paragraph", content: [bold("Bold text")] }] },
  });
  editor.commands.setTextSelection(5);
  return editor;
}

/** Every text run of the document, with the names of its marks. */
const runs = (e: Editor) => {
  const found: { text: string; marks: string[] }[] = [];
  e.state.doc.descendants((node) => {
    if (node.isText) found.push({ text: node.text!, marks: node.marks.map((m) => m.type.name) });
  });
  return found;
};

describe("paste without formatting", () => {
  it("puts the text in with no marks, the caret's bold included, lines as paragraphs", () => {
    const e = open();
    e.view.pasteText("plain one\nplain two");
    expect(runs(e)).toEqual([
      { text: "Bold", marks: ["bold"] },
      { text: "plain one", marks: [] },
      { text: "plain two", marks: [] },
      { text: " text", marks: ["bold"] },
    ]);
    expect(e.state.doc.childCount).toBe(2);
  });

  it("is one undo step", () => {
    const e = open();
    e.view.pasteText("plain one\nplain two");
    e.commands.undo();
    expect(e.state.doc.textContent).toBe("Bold text");
    expect(e.state.doc.childCount).toBe(1);
  });

  it("leaves a paste with formatting as it was", () => {
    const e = open();
    e.view.pasteHTML("<p><em>slanted</em></p>");
    expect(runs(e).find((r) => r.text === "slanted")?.marks).toEqual(["italic"]);
  });

  it("reads the clipboard's text from Edit's item", async () => {
    clipboard(vi.fn().mockResolvedValue("from the menu"));
    const e = open();
    expect(await pastePlainClipboard(e)).toBe("done");
    expect(runs(e).find((r) => r.text === "from the menu")?.marks).toEqual([]);
  });

  it("reads the clipboard on ⌘⇧V where the browser doesn't paste, and says when it may not", async () => {
    const press = (e: Editor) =>
      e.view.dom.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "v",
          code: "KeyV",
          metaKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

    clipboard(vi.fn().mockResolvedValue("from the keys"));
    const refused = vi.fn();
    const e = open(refused);
    press(e);
    await settle();
    expect(runs(e).find((r) => r.text === "from the keys")?.marks).toEqual([]);
    expect(refused).not.toHaveBeenCalled();

    clipboard(vi.fn().mockRejectedValue(new DOMException("No", "NotAllowedError")));
    press(e);
    await settle();
    expect(refused).toHaveBeenCalledOnce();
  });

  it("says when the browser won't let it read the clipboard", async () => {
    clipboard(vi.fn().mockRejectedValue(new DOMException("No", "NotAllowedError")));
    const e = open();
    expect(await pastePlainClipboard(e)).toBe("refused");
    expect(e.state.doc.textContent).toBe("Bold text");
  });
});

describe("Edit > Paste", () => {
  it("pastes the clipboard's HTML where the browser's paste event can't carry it", async () => {
    // A browser that makes the DataTransfer but drops it from the event it builds.
    vi.stubGlobal(
      "DataTransfer",
      class {
        setData() {}
      },
    );
    const item = {
      types: ["text/html", "text/plain"],
      getType: (type: string) =>
        Promise.resolve(new Blob([type === "text/html" ? "<p><em>pasted</em></p>" : "pasted"])),
    };
    Object.defineProperty(navigator, "clipboard", {
      value: { read: vi.fn().mockResolvedValue([item]) },
      configurable: true,
    });
    const e = open();
    expect(await pasteClipboard(e)).toBe("done");
    expect(runs(e).find((r) => r.text === "pasted")?.marks).toEqual(["italic"]);
  });
});
