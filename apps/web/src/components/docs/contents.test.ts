// @vitest-environment jsdom
import { doc, footnote, heading, para, type DocJSON } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { isEnabled, runCommand, type DocUi } from "./commands";
import { DOC_EXTENSIONS } from "./doc-body";
import { contentsOf } from "./extensions/contents";

/*
 * Insert > Table of contents: its entries are the headings, numbered when they are, and follow them a frame after
 * a change; it goes in at the caret, the caret after it; one Backspace takes it out when it's selected; Enter on
 * it takes the keyboard to its entries, the arrows move along them, Enter jumps and Escape comes back.
 */

beforeAll(() => {
  globalThis.ClipboardEvent ??= class extends Event {} as unknown as typeof ClipboardEvent;
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  Element.prototype.scrollIntoView ??= () => undefined;
});

const made: Editor[] = [];
function open(content: DocJSON) {
  const host = document.createElement("div");
  document.body.append(host);
  const editor = new Editor({ element: host, extensions: DOC_EXTENSIONS, content: content as JSONContent });
  made.push(editor);
  return editor;
}
afterEach(() => {
  for (const editor of made.splice(0)) {
    editor.view.dom.parentElement?.remove();
    editor.destroy();
  }
});

// The text's own commands only: no header or note is open.
const ui = {
  headerEditor: () => null,
  nestedEditor: () => null,
  nestedOnly: () => false,
} as unknown as DocUi;
const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
const contents = (e: Editor) => e.view.dom.querySelector<HTMLElement>("[data-toc]")!;
const entries = (e: Editor) =>
  [...contents(e).querySelectorAll<HTMLElement>("[data-toc-text]")].map((t) => t.textContent);
const withContents = (style: "page_numbers" | "links", ...blocks: DocJSON[]) =>
  doc({ type: "tableOfContents", attrs: { style } }, ...blocks);

describe("the table of contents' entries", () => {
  it("are Heading 1 to 3 with words, a footnote's text left out, each with its number when headings are numbered", () => {
    const content = doc(
      para("Title"),
      heading(1, "Definitions"),
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Terms" }, footnote("A note")] },
      heading(3, "  "),
      heading(3, "Notice"),
    );
    const e = open({ ...content, attrs: { headingNumbering: "legal" } });
    const listed = contentsOf(e.state).map(({ level, text, label }) => ({ level, text, label }));
    expect(listed).toEqual([
      { level: 1, text: "Definitions", label: expect.any(String) },
      { level: 2, text: "Terms", label: expect.any(String) },
      { level: 3, text: "Notice", label: expect.any(String) },
    ]);
    // No page numbers in Pageless: there's no layout.
    expect(contentsOf(e.state).every((entry) => entry.page === undefined)).toBe(true);
  });

  it("are drawn indented by level, and follow a new heading and a renamed one a frame later", async () => {
    const e = open(withContents("page_numbers", heading(1, "Definitions"), para("Text")));
    expect(entries(e)).toEqual(["Definitions"]);
    expect(contents(e).querySelector<HTMLElement>("[data-toc-entry]")!.dataset.level).toBe("1");
    // Renamed: "Definitions" to "Definitions and terms".
    const at = e.state.doc.child(1).nodeSize + e.state.doc.child(0).nodeSize - 1;
    e.view.dispatch(e.state.tr.insertText(" and terms", at));
    // Added: a Heading 2 at the end.
    e.chain().setTextSelection(e.state.doc.content.size - 1).run();
    e.view.dispatch(
      e.state.tr.insert(
        e.state.doc.content.size,
        e.schema.nodes.heading!.create({ level: 2 }, e.schema.text("Scope")),
      ),
    );
    await frame();
    expect(entries(e)).toEqual(["Definitions and terms", "Scope"]);
    expect(contents(e).querySelectorAll("[data-toc-entry]")[1]!.getAttribute("data-level")).toBe("2");
  });

  it("say where the headings will show when there are none", () => {
    const e = open(withContents("links", para("Text")));
    expect(contents(e).querySelector<HTMLElement>("[data-toc-empty]")!.hidden).toBe(false);
    expect(entries(e)).toEqual([]);
  });

  it("are blue links in the links style, with no leader or page", () => {
    const e = open(withContents("links", heading(1, "Definitions")));
    expect(contents(e).dataset.toc).toBe("links");
    expect(contents(e).querySelector("[data-toc-leader]")).toBeNull();
    expect(contents(e).querySelector("a[data-toc-link]")).not.toBeNull();
  });
});

describe("Insert > Table of contents", () => {
  it("goes in at the caret, an empty line replaced, the caret on the line after it", () => {
    const e = open(doc(heading(1, "Definitions"), para(""), para("After")));
    const empty = e.state.doc.child(0).nodeSize + 1;
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, empty)));
    expect(runCommand("contents.page_numbers", e, ui)).toBe(true);
    const types = [] as string[];
    e.state.doc.forEach((node) => void types.push(node.type.name));
    expect(types).toEqual(["heading", "tableOfContents", "paragraph"]);
    expect(e.state.selection.$from.parent.textContent).toBe("After");
    expect(entries(e)).toEqual(["Definitions"]);
  });

  it("isn't offered in a list or a table", () => {
    const e = open(doc({ type: "bulletList", content: [{ type: "listItem", content: [para("Item")] }] }));
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, 3)));
    expect(isEnabled("contents.links", e, ui)).toBe(false);
    expect(runCommand("contents.links", e, ui)).toBe(false);
  });

  it("is reversed by one undo, and removed by one Backspace when it's selected", () => {
    const e = open(withContents("page_numbers", heading(1, "Definitions")));
    e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, 0)));
    e.view.dom.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }),
    );
    expect(e.state.doc.firstChild!.type.name).toBe("heading");
    expect(runCommand("undo", e, ui)).toBe(true);
    expect(e.state.doc.firstChild!.type.name).toBe("tableOfContents");
  });

  it("reads back from what's copied: a div with its style", () => {
    const e = open(doc(para("")));
    e.commands.setContent('<div data-toc="links"></div><h1>Scope</h1>');
    expect(e.state.doc.firstChild!.type.name).toBe("tableOfContents");
    expect(e.state.doc.firstChild!.attrs.style).toBe("links");
    expect(e.getText().trim()).toBe("Scope");
  });
});

describe("the table of contents from the keyboard", () => {
  it("takes the keyboard on Enter, moves with the arrows, jumps on Enter and comes back on Escape", () => {
    const e = open(withContents("page_numbers", heading(1, "Definitions"), heading(2, "Terms")));
    e.view.focus();
    e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, 0)));
    expect(e.state.selection).toBeInstanceOf(NodeSelection);
    const press = (target: EventTarget, key: string) =>
      target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    const before = e.state.doc;
    press(e.view.dom, "Enter");
    const links = [...contents(e).querySelectorAll<HTMLElement>("[data-toc-link]")];
    expect(document.activeElement).toBe(links[0]);
    // Nothing in the text changed: Enter went to the table of contents.
    expect(e.state.doc.eq(before)).toBe(true);
    press(links[0]!, "ArrowDown");
    expect(document.activeElement).toBe(links[1]);
    press(links[1]!, "Escape");
    expect(e.state.selection).toBeInstanceOf(NodeSelection);
    expect(e.state.selection.from).toBe(0);
    press(e.view.dom, "Enter");
    press(links[0]!, "ArrowDown");
    press(links[1]!, "Enter");
    // The caret at the start of "Terms".
    expect(e.state.selection.$from.parent.textContent).toBe("Terms");
    expect(e.state.selection.$from.parentOffset).toBe(0);
  });

  it("jumps on a click", () => {
    const e = open(withContents("links", para("Text"), heading(1, "Scope")));
    contents(e).querySelector<HTMLElement>("[data-toc-link]")!.click();
    expect(e.state.selection.$from.parent.textContent).toBe("Scope");
  });

  it("has the caret in the heading as it jumps, so what's typed at once goes there", () => {
    const e = open(withContents("links", heading(1, "Definitions"), para("Text"), heading(1, "Notice")));
    // As a browser does: a text that takes the keyboard gets a caret at its start.
    const first = e.view.dom.querySelector("h1")!.firstChild!;
    e.view.dom.addEventListener("focus", () => document.getSelection()!.collapse(first, 0), { capture: true });
    contents(e).querySelectorAll<HTMLElement>("[data-toc-link]")[1]!.click();
    expect(document.activeElement).toBe(e.view.dom);
    const caret = document.getSelection()!;
    expect([caret.anchorNode!.textContent, caret.anchorOffset]).toEqual(["Notice", 0]);
  });
});
