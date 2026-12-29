// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PageLayout, setPageGeometry } from "./extensions/page-layout";
import { WordCountDialog } from "./word-count";

/* The Word count's Pages: counted once every page is laid out, and followed while the dialog is open. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let editor: Editor;

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const element = document.body.appendChild(document.createElement("div"));
  editor = new Editor({
    element,
    extensions: [StarterKit, PageLayout],
    content: "<p>One two three.</p><p>Four.</p>",
  });
});
afterEach(() => {
  act(() => root.unmount());
  editor.destroy();
  document.body.innerHTML = "";
});

const show = (paged: boolean) =>
  act(() =>
    root.render(
      <WordCountDialog
        open
        onOpenChange={() => {}}
        editor={editor}
        paged={paged}
        showWhileTyping={false}
        onShowWhileTyping={() => {}}
      />,
    ),
  );
const rows = () =>
  Object.fromEntries(
    [...document.querySelectorAll("[role=dialog] dl > div")].map((row) => [
      row.querySelector("dt")!.textContent,
      row.querySelector("dd")!.textContent,
    ]),
  );

describe("the word count's pages", () => {
  it("say they're being counted until the layout is done, then how many", async () => {
    setPageGeometry(editor, { textHeight: 864, gap: 204, textWidth: 624, scale: 1 });
    show(true);
    expect(rows()).toMatchObject({ Pages: "Counting…", Words: "4" });
    await act(() =>
      vi.waitFor(() => expect(editor.view.dom.getAttribute("data-layout")).toBe("done")),
    );
    expect(rows()).toMatchObject({ Pages: "1", Words: "4" });
  });

  it("aren't there without pages", () => {
    show(false);
    expect(rows()).toMatchObject({ Words: "4" });
    expect(rows()).not.toHaveProperty("Pages");
  });
});
