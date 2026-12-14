// @vitest-environment jsdom
import { bodyText, countWords, searchText, type DocJSON } from "@spector/core/docs";
import { Editor, getSchema, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it } from "vitest";
import { PAGE_BREAK_INSERTED, PageBreak } from "./extensions/page-break";
import { textIndex, toDocRange } from "./text-index";

/*
 * Insert > Page break (⌘Enter): a block that holds no text. The body text (search, previews) gives it
 * nothing, and find's text has no stand-in for it, so a match is in the text before it or after it,
 * never across it.
 */

const text = (value: string): JSONContent => ({ type: "text", text: value });
const paragraph = (value: string): JSONContent => ({ type: "paragraph", content: [text(value)] });
const content: JSONContent = {
  type: "doc",
  content: [paragraph("Before the break"), { type: "pageBreak" }, paragraph("after it")],
};

describe("a page break in the document's text", () => {
  const schema = getSchema([StarterKit, PageBreak]);
  const doc = schema.nodeFromJSON(content);

  it("gives the body text nothing: the lines either side, and no stand-in", () => {
    expect(bodyText(doc.toJSON() as DocJSON)).toBe("Before the break\nafter it");
    expect(countWords(bodyText(doc.toJSON() as DocJSON)).words).toBe(5);
  });

  it("is no line of find's text, and find never matches across it", () => {
    const index = textIndex(doc);
    expect(index.text).toBe("Before the break\nafter it");
    expect(index.blocks).toHaveLength(2);
    // "after" is where it is in the document: past the break.
    const at = index.text.indexOf("after");
    const range = toDocRange(index, at, at + "after".length)!;
    expect(doc.textBetween(range.from, range.to)).toBe("after");
    const options = { matchCase: false, regex: false };
    expect(searchText(index.text, "break after", options)).toEqual({ matches: [], cut: false });
    expect(searchText(index.text, "break.after", { ...options, regex: true })).toEqual({
      matches: [],
      cut: false,
    });
    expect(searchText(index.text, "after", options)).toEqual({
      matches: [{ from: at, to: at + 5 }],
      cut: false,
    });
  });

  it("reads back from what a Docs document copies", () => {
    const html = '<p>One</p><div data-page-break="" style="break-after: page"></div><p>Two</p>';
    const editor = new Editor({ extensions: [StarterKit, PageBreak], content: html });
    expect(editor.getJSON().content?.map((n) => n.type)).toEqual([
      "paragraph",
      "pageBreak",
      "paragraph",
    ]);
    expect(editor.getHTML()).toContain('data-page-break=""');
    editor.destroy();
  });
});

describe("setPageBreak", () => {
  let editor: Editor | null = null;
  afterEach(() => {
    editor?.destroy();
    editor = null;
  });
  const open = (doc: JSONContent) => {
    editor = new Editor({ extensions: [StarterKit, PageBreak], content: doc });
    return editor;
  };
  const types = (e: Editor) => e.getJSON().content?.map((n) => n.type);

  it("splits the paragraph at the caret, with the caret on the line after the break", () => {
    const e = open({ type: "doc", content: [paragraph("Firstsecond")] });
    e.commands.setTextSelection(6);
    let inserted = false;
    e.on("transaction", ({ transaction }) => {
      if (transaction.getMeta(PAGE_BREAK_INSERTED)) inserted = true;
    });
    expect(e.commands.setPageBreak()).toBe(true);
    expect(types(e)).toEqual(["paragraph", "pageBreak", "paragraph"]);
    expect(e.state.doc.child(0).textContent).toBe("First");
    expect(e.state.selection.$from.parent.textContent).toBe("second");
    expect(e.state.selection.$from.parentOffset).toBe(0);
    expect(inserted).toBe(true);
  });

  it("makes a line after a break at the end of the document", () => {
    const e = open({ type: "doc", content: [paragraph("The end")] });
    e.commands.setTextSelection(8);
    e.commands.setPageBreak();
    expect(types(e)).toEqual(["paragraph", "pageBreak", "paragraph"]);
    expect(e.state.selection.$from.parent.type.name).toBe("paragraph");
    expect(e.state.selection.$from.parent.textContent).toBe("");
  });

  it("is one undo step", () => {
    const e = open({ type: "doc", content: [paragraph("Firstsecond")] });
    e.commands.setTextSelection(6);
    e.commands.setPageBreak();
    e.commands.undo();
    expect(types(e)).toEqual(["paragraph"]);
    expect(e.state.doc.textContent).toBe("Firstsecond");
  });
});
