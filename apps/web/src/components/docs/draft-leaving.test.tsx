// @vitest-environment jsdom
import { DRAFT_ID, DRAFTED, type DocJSON } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DOC_EXTENSIONS } from "./doc-body";
import { DraftLeaving, leftWords, SharingUnfinished, type DraftLeavingHandle } from "./draft-leaving";

/** A word before a document that isn't finished is downloaded, printed or shared. */

let root: Root;
let editor: Editor;
const go = vi.fn();
const onGoTo = vi.fn();
const onReturn = vi.fn((e: Event) => e.preventDefault());
const handle = createRef<DraftLeavingHandle>();

const line = (text: string, checks?: string[]): DocJSON => ({ type: "paragraph", attrs: checks ? { [DRAFTED]: checks, [DRAFT_ID]: "d1" } : {}, content: [{ type: "text", text }] });
const show = (...content: DocJSON[]) => {
  editor = new Editor({ element: document.body.appendChild(document.createElement("div")), extensions: DOC_EXTENSIONS, content: { type: "doc", content } });
  act(() => root.render(<DraftLeaving ref={handle} editor={editor} onGoTo={onGoTo} onReturn={onReturn} />));
};
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name);
/** Presses it, and waits for what comes once the dialog has gone. */
const press = async (name: string, then: () => void) => {
  act(() => button(name)!.click());
  await act(() => vi.waitFor(() => expect(then).toHaveBeenCalled()));
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  vi.resetAllMocks();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  editor.destroy();
  document.body.innerHTML = "";
});

describe("downloading and printing", () => {
  it("go on at once when the document is finished", () => {
    show(line("All read."));
    act(() => handle.current!.before("print", go));
    expect(go).toHaveBeenCalledOnce();
    expect(dialog()).toBeNull();
  });

  it("wait for an answer when it isn't, and go on once the dialog is gone", async () => {
    show(line("Between us and [NEEDED: the other party].", []), line("For two years.", ["two"]));
    act(() => handle.current!.before("download", go));
    expect(dialog()!.textContent).toContain("Download this before it's finished?");
    expect(dialog()!.textContent).toContain("Spector put 2 paragraphs here that nobody has read yet. One has something to check. 1 blank is still to fill: the other party.");
    expect(go).not.toHaveBeenCalled();
    go.mockImplementation(() => expect(dialog()).toBeNull());
    await press("Download anyway", go);
    expect(go).toHaveBeenCalledOnce();
    expect(onGoTo).not.toHaveBeenCalled();
  });

  it("lead to the first paragraph to read, and nothing goes out", async () => {
    show(line("Mine, with [NEEDED: a date]."), line("Spector's.", []));
    act(() => handle.current!.before("print", go));
    await press("Read them first", onGoTo);
    expect(dialog()).toBeNull();
    const second = editor.state.doc.firstChild!.nodeSize;
    expect(onGoTo).toHaveBeenCalledWith({ from: second + 1, to: second + 1 });
    expect(go).not.toHaveBeenCalled();
  });

  it("lead to the first blank when all of it is read, past one that's only suggested", async () => {
    const suggested: DocJSON = { type: "paragraph", content: [{ type: "text", text: "[NEEDED: a rate]", marks: [{ type: "insertion", attrs: { id: "s1" } }] }] };
    show(suggested, line("Due on [NEEDED: a date]."));
    act(() => handle.current!.before("print", go));
    await press("Go to the first blank", onGoTo);
    const { from, to } = onGoTo.mock.calls[0]![0] as { from: number; to: number };
    expect(editor.state.doc.textBetween(from, to)).toBe("[NEEDED: a date]");
  });

  it("lead to a merge field nothing filled, when it comes first", async () => {
    show({ type: "paragraph", content: [{ type: "text", text: "At " }, { type: "mergeField", attrs: { key: "Fee.HourlyRate" } }] }, line("Due on [NEEDED: a date]."));
    act(() => handle.current!.before("print", go));
    expect(dialog()!.textContent).toContain("2 blanks are still to fill");
    await press("Go to the first blank", onGoTo);
    expect(onGoTo).toHaveBeenCalledWith({ from: 4, to: 5 });
  });

  it("are left for later by Esc", async () => {
    show(line("Spector's.", []));
    act(() => handle.current!.before("print", go));
    act(() => void dialog()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await act(() => vi.waitFor(() => expect(onReturn).toHaveBeenCalled()));
    expect(dialog()).toBeNull();
    expect(go).not.toHaveBeenCalled();
  });
});

describe("sharing", () => {
  it("says what's left over the people, and nothing for a finished document", () => {
    show(line("Spector's.", []));
    act(() => root.render(<SharingUnfinished editor={editor} onGoTo={onGoTo} />));
    expect(document.querySelector('[role="note"]')!.textContent).toContain("Spector put 1 paragraph here that nobody has read yet.");
    act(() => button("Read them first")!.click());
    expect(onGoTo).toHaveBeenCalledWith({ from: 1, to: 1 });
    editor.destroy();
    show(line("Mine."));
    act(() => root.render(<SharingUnfinished key="again" editor={editor} onGoTo={onGoTo} />));
    expect(document.querySelector('[role="note"]')).toBeNull();
  });
});

describe("the words", () => {
  it("name three blanks and count the rest, each once", () => {
    const blanks = ["the date.", "", "the price", "the date", "the seller", "the buyer", "the court"];
    expect(leftWords({ paragraphs: 0, toCheck: 0, blanks })).toBe("7 blanks are still to fill: the date, the price, the seller, and 2 more.");
    expect(leftWords({ paragraphs: 3, toCheck: 2, blanks: [""] })).toBe("Spector put 3 paragraphs here that nobody has read yet. 2 have something to check. 1 blank is still to fill.");
  });
});
