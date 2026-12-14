// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { MatterField, type FoundMatter } from "./matter-field";

/*
 * The matter search (Calendar, Slice 2) is a combobox: typing finds matters, the arrow keys move through them, Enter
 * picks one without sending the form, and Esc closes the list without closing what it sits in.
 */

const HARBOR: FoundMatter = { id: "9a3f1c2e-4b5d-4e6f-8a7b-1c2d3e4f5a6b", name: "Harbor Lane lease", clientName: "Harbor Lane LLC" };
const HALE: FoundMatter = { id: "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e", name: "Hale estate", clientName: "Hale family trust" };

let root: Root | null = null;
let matters: FoundMatter[] = [HARBOR, HALE];
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  matters = [HARBOR, HALE];
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ matters }), { status: 200, headers: { "content-type": "application/json" } })),
  );
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

function field() {
  const onChange = vi.fn();
  const submit = vi.fn((e: React.FormEvent) => e.preventDefault());
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <TooltipProvider>
        <form onSubmit={submit}>
          <MatterField matter={null} onChange={onChange} error={null} />
          <button type="submit">Save</button>
        </form>
      </TooltipProvider>,
    ),
  );
  return { box: document.querySelector<HTMLInputElement>("[role='combobox']")!, onChange, submit };
}

async function search(box: HTMLInputElement, text: string) {
  await act(async () => {
    box.focus();
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  // The search waits 150ms after the last keystroke.
  await act(() => new Promise((done) => setTimeout(done, 200)));
}

function key(el: HTMLElement, name: string) {
  const e = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
  act(() => {
    el.dispatchEvent(e);
  });
  return e;
}

describe("the matter search", () => {
  it("picks a matter with the arrow keys and Enter, without sending the form", async () => {
    const { box, onChange, submit } = field();
    await search(box, "ha");
    const options = [...document.querySelectorAll("[role='option']")];
    expect(options.map((o) => o.getAttribute("aria-selected"))).toEqual(["true", "false"]);
    expect(box.getAttribute("aria-activedescendant")).toBe(options[0]!.id);
    key(box, "ArrowDown");
    expect(box.getAttribute("aria-activedescendant")).toBe(options[1]!.id);
    const enter = key(box, "Enter");
    expect(enter.defaultPrevented).toBe(true);
    expect(onChange).toHaveBeenCalledWith(HALE);
    expect(submit).not.toHaveBeenCalled();
  });

  it("doesn't send the form on Enter while a search is typed and nothing is picked", async () => {
    const { box, onChange } = field();
    matters = [];
    await search(box, "zz");
    expect(key(box, "Enter").defaultPrevented).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("closes the list on Esc and keeps the Esc from closing what it sits in", async () => {
    const { box } = field();
    await search(box, "ha");
    expect(document.querySelector("[role='listbox']")).not.toBeNull();
    const esc = key(box, "Escape");
    expect(esc.defaultPrevented).toBe(true);
    expect(document.querySelector("[role='listbox']")).toBeNull();
    expect(box.getAttribute("aria-expanded")).toBe("false");
  });

  it("makes each option the choice itself, and says no match outside the list", async () => {
    const { box, onChange } = field();
    await search(box, "ha");
    expect(document.querySelector("[role='option'] button")).toBeNull();
    act(() => document.querySelectorAll<HTMLElement>("[role='option']")[0]!.click());
    expect(onChange).toHaveBeenCalledWith(HARBOR);

    matters = [];
    await search(box, "zz");
    expect(document.querySelector("[role='listbox']")).toBeNull();
    expect(document.body.textContent).toContain("No matters match.");
  });
});
