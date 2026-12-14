// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ChipDatePicker } from "./chip-date";
import { DocChips } from "./extensions/mention";

/*
 * A date chip's picker holds the chip's place in the document (Task 12), so it closes when the text changes
 * under it or stops being editable: Change only ever changes the chip it opened on.
 */

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let editor: Editor | null = null;
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  editor?.destroy();
  editor = null;
  document.body.innerHTML = "";
});

const DUE = { kind: "date", id: null, label: "Dec 13, 2026", date: "2026-12-13" };

/** "Due " and a date chip (at position 5), with the chip's picker open. */
function open() {
  const host = document.createElement("div");
  document.body.append(host);
  const e = new Editor({
    element: host,
    extensions: [
      StarterKit,
      DocChips({ onOpen: () => undefined, items: () => [], render: () => ({}) }),
    ],
    content: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Due " },
            { type: "mention", attrs: DUE },
          ],
        },
      ],
    },
  });
  editor = e;
  const onClose = vi.fn();
  const pickerHost = document.createElement("div");
  document.body.append(pickerHost);
  root = createRoot(pickerHost);
  const draw = (editable: boolean) =>
    act(() =>
      root!.render(<ChipDatePicker editor={e} pos={5} editable={editable} onClose={onClose} />),
    );
  draw(true);
  return { editor: e, onClose, draw };
}

const picker = () => document.querySelector('[role="dialog"][aria-label="Change date"]');

describe("a date chip's picker", () => {
  it("opens on the chip's date and stays open while only the selection moves", () => {
    const { editor, onClose } = open();
    expect(picker()).not.toBeNull();
    expect(picker()!.querySelector("input")!.value).toBe("2026-12-13");
    act(() => {
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2)));
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes when the text changes under it", () => {
    const { editor, onClose } = open();
    act(() => {
      editor.commands.insertContentAt(1, "Now ");
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("closes when the text stops being editable", () => {
    const { onClose, draw } = open();
    draw(false);
    expect(onClose).toHaveBeenCalled();
  });
});
