// @vitest-environment jsdom
import { markupToDoc } from "@spector/core/agreements";
import { Editor } from "@tiptap/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { AGREEMENT_EXTENSIONS } from "./agreement-editor";
import { DraftToolbar, SPECTOR_MENU } from "./draft-tools";

vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ findClauses: vi.fn(async () => []), saveClause: vi.fn() }));

const [onWrite, onReword, onProofread, onImprove, onFill] = [vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn()];
let root: Root;
let editor: Editor;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.clearAllMocks();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  editor = new Editor({ extensions: AGREEMENT_EXTENSIONS, content: markupToDoc("# Letter\n\nWe act in the lease.") });
});
afterEach(() => {
  act(() => root.unmount());
  editor.destroy();
  document.body.innerHTML = "";
});

const draw = (e: Editor | null, more: { onWrite?: () => void; onProofread?: () => void; onImprove?: () => void; onFill?: () => void } = { onWrite, onProofread, onImprove, onFill }) =>
  act(() =>
    root.render(
      <TooltipProvider>
        <DraftToolbar editor={e} onReword={onReword} {...more} />
      </TooltipProvider>,
    ),
  );
const button = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
const item = (name: string) => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((i) => i.textContent === name);
const open = (name: string) => act(async () => void button(name).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));

describe("a draft's toolbar", () => {
  it("works as soon as the editor is there, though it was drawn first and nothing has been typed", () => {
    draw(null);
    expect([button("Bold").disabled, button(SPECTOR_MENU).disabled]).toEqual([true, true]);
    draw(editor);
    expect([button("Bold").disabled, button(SPECTOR_MENU).disabled]).toEqual([false, false]);
  });

  it("has Spector write a clause wherever the caret is, and reword only what's selected", async () => {
    draw(editor);
    await open(SPECTOR_MENU);
    expect(item("Shorter")!.getAttribute("aria-disabled")).toBe("true");
    act(() => item("Write a clause…")!.click());
    expect(onWrite).toHaveBeenCalledOnce();

    act(() => void editor.commands.setTextSelection({ from: 10, to: 16 }));
    await open(SPECTOR_MENU);
    act(() => item("Shorter")!.click());
    expect(onReword).toHaveBeenCalledExactlyOnceWith("shorter");
  });

  it("has Spector proofread the whole draft, find its loose ends or fill in its blanks, with nothing selected", async () => {
    draw(editor);
    await open(SPECTOR_MENU);
    act(() => item("Proofread it")!.click());
    expect(onProofread).toHaveBeenCalledOnce();
    await open(SPECTOR_MENU);
    act(() => item("Improve it")!.click());
    expect(onImprove).toHaveBeenCalledOnce();
    await open(SPECTOR_MENU);
    act(() => item("Fill in the blanks")!.click());
    expect(onFill).toHaveBeenCalledOnce();
  });

  it("has only what's on: rewording alone waits for a selection", async () => {
    draw(editor, {});
    await open(SPECTOR_MENU);
    expect([item("Write a clause…"), item("Proofread it"), item("Improve it"), item("Fill in the blanks")]).toEqual([undefined, undefined, undefined, undefined]);
    expect(item("Shorter")!.getAttribute("aria-disabled")).toBe("true");
  });
});
