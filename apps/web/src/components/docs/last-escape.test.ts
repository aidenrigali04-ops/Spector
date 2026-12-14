// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LastEscape } from "./extensions/last-escape";
import { isPainting, PaintFormat } from "./extensions/paint-format";

/*
 * Escape in the text leaves full screen, but only one the editor had no use for: ProseMirror cancels
 * every Escape's default, so the page can't tell from the event alone.
 */

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
  document.body.replaceChildren();
});

const make = (run: () => boolean) => {
  editor = new Editor({
    // In the page, so an Escape the editor lets go reaches the window.
    element: document.body.appendChild(document.createElement("div")),
    extensions: [StarterKit, PaintFormat, LastEscape.configure({ run })],
    content: "<p>Some text</p>",
  });
  return editor;
};

const escape = (target: Element, key = "Escape") => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  const heard = vi.fn();
  window.addEventListener("keydown", heard);
  target.dispatchEvent(event);
  window.removeEventListener("keydown", heard);
  return { event, reachedWindow: heard.mock.calls.length > 0 };
};

describe("Escape the editor had no use for", () => {
  it("goes to the page, and stops there", () => {
    const run = vi.fn(() => true);
    const { view } = make(run);
    const { event, reachedWindow } = escape(view.dom);
    expect(run).toHaveBeenCalledOnce();
    expect(event.defaultPrevented).toBe(true);
    expect(reachedWindow).toBe(false);
  });

  it("goes on when the page has no use for it either", () => {
    const run = vi.fn(() => false);
    const { view } = make(run);
    const { reachedWindow } = escape(view.dom);
    expect(run).toHaveBeenCalledOnce();
    expect(reachedWindow).toBe(true);
  });

  it("is paint format's first: Escape turns it off and the page doesn't hear it", () => {
    const run = vi.fn(() => true);
    const ed = make(run);
    ed.commands.startPaintFormat(true);
    expect(isPainting(ed.state)).toBe(true);
    escape(ed.view.dom);
    expect(isPainting(ed.state)).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it("leaves other keys alone", () => {
    const run = vi.fn(() => true);
    const { view } = make(run);
    escape(view.dom, "Tab");
    expect(run).not.toHaveBeenCalled();
  });
});
