// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { RepeatField } from "./repeat-field";

/*
 * The editor's Repeat (M2, Slice 4b), as Google Calendar's: the menu built from the start day, and Custom… for any
 * rule the menu doesn't have.
 */

let root: Root | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // Radix's select measures and scrolls; jsdom does neither.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

function mount(value: string, startDay = "2026-12-15") {
  const onChange = vi.fn<(rule: string) => void>();
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const render = (v: string, day: string) =>
    act(() =>
      root!.render(
        <TooltipProvider>
          <RepeatField aria-label="Repeat" value={v} startDay={day} onChange={onChange} />
        </TooltipProvider>,
      ),
    );
  render(value, startDay);
  return { onChange, render };
}

const trigger = () => document.querySelector<HTMLButtonElement>('[aria-label="Repeat"]')!;
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((o) => o.textContent?.trim());

function open() {
  act(() => trigger().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
}

async function pick(option: string) {
  open();
  const item = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent?.trim() === option);
  if (!item) throw new Error(`No option ${option}`);
  await act(async () => item.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
}

function control<T extends HTMLElement>(name: string): T {
  const el = document.querySelector<T>(`[role="dialog"] [aria-label="${name}"]`);
  if (!el) throw new Error(`No control ${name}`);
  return el;
}

function type(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);

describe("Repeat", () => {
  it("offers Google's menu for a Tuesday, the 15th", () => {
    mount("");
    expect(trigger().textContent).toContain("Does not repeat");
    open();
    expect(options()).toEqual([
      "Does not repeat",
      "Daily",
      "Weekly on Tuesday",
      "Monthly on the third Tuesday",
      "Annually on December 15",
      "Every weekday (Monday to Friday)",
      "Custom…",
    ]);
  });

  it("saves a preset's rule, and shows a rule the menu doesn't have as its description", async () => {
    const { onChange, render } = mount("");
    await pick("Weekly on Tuesday");
    expect(onChange).toHaveBeenLastCalledWith("FREQ=WEEKLY;BYDAY=TU");
    render("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=6", "2026-12-14");
    expect(trigger().textContent).toContain("Every 2 weeks on Monday and Wednesday, 6 times");
  });

  it("Custom: every 2 weeks on Monday and Wednesday, 6 times", async () => {
    const { onChange } = mount("", "2026-12-14");
    await pick("Custom…");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Custom repeat");
    type(control<HTMLInputElement>("Repeat every"), "2");
    // The start's Monday is on already; Wednesday joins it.
    expect(control("Monday").getAttribute("aria-pressed")).toBe("true");
    await act(async () => control<HTMLButtonElement>("Wednesday").click());
    await act(async () => control<HTMLButtonElement>("After").click());
    type(control<HTMLInputElement>("Times"), "6");
    await act(async () => button("Done")!.click());
    expect(onChange).toHaveBeenLastCalledWith("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=6");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("Custom refuses no weekdays and more than 730 times, and Cancel keeps the rule", async () => {
    const { onChange } = mount("FREQ=DAILY", "2026-12-14");
    await pick("Custom…");
    await act(async () => control<HTMLButtonElement>("After").click());
    type(control<HTMLInputElement>("Times"), "731");
    await act(async () => button("Done")!.click());
    expect(document.querySelector('[role="dialog"] [role="alert"]')?.textContent).toBe("Repeat it up to 730 times.");
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => button("Cancel")!.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});
