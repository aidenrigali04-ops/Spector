// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  ADD_TO_CONTEXT_COPY,
  ADDED_AS_NOTE_COPY,
  ADDED_TO_CONTEXT_COPY,
  SELECTION_TOO_LONG,
} from "@/lib/fact-sheet-copy";

const addToClientContextAction = vi.fn();
vi.mock("@/app/(paper)/(app)/matters/[id]/actions", () => ({
  addToClientContextAction: (...a: unknown[]) => addToClientContextAction(...a),
}));

const { ClientContextProvider, SelectionPopover } = await import("./selection-popover");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
  addToClientContextAction.mockReset();
});

const MATTER = { id: "6f1c2f8e-0000-4000-8000-000000000001", name: "Bellhaven contract dispute" };
const CHECK = { kind: "check" as const, ref: "/checks/run-1", title: "Brief.pdf" };
const CASE = {
  kind: "case" as const,
  ref: "https://www.courtlistener.com/opinion/1/x/",
  title: "Lawrence v. Texas",
};
const PASSAGE = "Bowers was not correct when it was decided.";

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const addButton = () =>
  [...document.querySelectorAll("button")].find((b) =>
    b.textContent?.includes(ADD_TO_CONTEXT_COPY),
  );

function render(matter: typeof MATTER | null) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <ClientContextProvider matter={matter}>
        <SelectionPopover source={CHECK}>
          <p id="reason">No negative treatment found.</p>
          <SelectionPopover source={CASE}>
            <blockquote id="passage">{PASSAGE}</blockquote>
          </SelectionPopover>
        </SelectionPopover>
      </ClientContextProvider>,
    ),
  );
}

function select(id: string) {
  const range = document.createRange();
  range.selectNodeContents(document.getElementById(id)!);
  act(() => {
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
}

const key = (init: KeyboardEventInit) =>
  act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })));

describe("SelectionPopover", () => {
  it("offers nothing with no matter open, and leaves the page as it was", () => {
    render(null);
    select("passage");
    expect(addButton()).toBeUndefined();
    expect(document.querySelector("[data-selection-popover]")).toBeNull();
  });

  it("adds the selected passage word for word with the innermost source, then says so", async () => {
    addToClientContextAction.mockResolvedValue({ ok: true });
    render(MATTER);
    select("passage");
    const button = addButton()!;
    expect(button.getAttribute("aria-keyshortcuts")).toBe("Alt+Shift+A");
    act(() => button.click());
    await flush();
    expect(addToClientContextAction).toHaveBeenCalledTimes(1);
    expect(addToClientContextAction).toHaveBeenCalledWith(MATTER.id, {
      text: PASSAGE,
      source: CASE,
    });
    expect(document.body.textContent).toContain(ADDED_TO_CONTEXT_COPY);
  });

  it("adds by keyboard with Alt+Shift+A, from the outer source; Escape closes", async () => {
    addToClientContextAction.mockResolvedValue({ ok: true });
    render(MATTER);
    select("reason");
    key({ key: "Escape" });
    expect(addButton()).toBeUndefined();
    select("reason");
    key({ key: "A", code: "KeyA", altKey: true, shiftKey: true });
    await flush();
    expect(addToClientContextAction).toHaveBeenCalledWith(MATTER.id, {
      text: "No negative treatment found.",
      source: CHECK,
    });
  });

  it("shows the reason it couldn't add, and lets the person try again", async () => {
    addToClientContextAction.mockResolvedValueOnce({ ok: false, error: SELECTION_TOO_LONG });
    render(MATTER);
    select("passage");
    act(() => addButton()!.click());
    await flush();
    expect(document.querySelector("[role=alert]")?.textContent).toBe(SELECTION_TOO_LONG);
    expect(addButton()!.disabled).toBe(false);
  });

  it("says when the text was added as the member's note, not as a quote", async () => {
    addToClientContextAction.mockResolvedValue({ ok: true, note: true });
    render(MATTER);
    select("passage");
    act(() => addButton()!.click());
    await flush();
    expect(document.body.textContent).toContain(ADDED_AS_NOTE_COPY);
  });
});
