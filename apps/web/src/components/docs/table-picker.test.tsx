// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TablePicker, type TableSize } from "./table-picker";

/*
 * Insert > Table's grid picker: one tab stop that the arrows grow, the size said as it changes, Enter
 * picking it; a pointer sizes it only when it moves, so one resting where the picker opened doesn't
 * take the size from the keyboard.
 */

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

function mount(onPick: (size: TableSize) => void) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <TablePicker open onOpenChange={() => {}} onPick={onPick} onCloseAutoFocus={() => {}} />,
    ),
  );
}

const grid = () => document.querySelector<HTMLElement>('[role="grid"]')!;
const square = (cols: number, rows: number) =>
  grid().querySelector<HTMLElement>(`[data-cols="${cols}"][data-rows="${rows}"]`)!;
const said = () => document.querySelector("[aria-live]")?.textContent;
const press = (key: string) =>
  act(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
const pointAt = (el: HTMLElement, x: number, y: number) =>
  act(() => {
    // jsdom has no PointerEvent; React reads pointer moves from any event of that name.
    const event = new MouseEvent("pointermove", { bubbles: true, clientX: x, clientY: y });
    el.dispatchEvent(event);
  });

describe("the table picker", () => {
  it("is a 20 × 20 grid, one tab stop, starting at 1 × 1", () => {
    mount(vi.fn());
    expect(grid().getAttribute("aria-label")).toBe("Table size");
    expect(grid().querySelectorAll('[role="gridcell"]')).toHaveLength(400);
    expect(grid().querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    expect(square(1, 1).tabIndex).toBe(0);
    expect(said()).toBe("1 × 1");
  });

  it("grows by arrows, says the size, and Enter picks it", () => {
    const onPick = vi.fn();
    mount(onPick);
    act(() => square(1, 1).focus());
    for (const key of ["ArrowRight", "ArrowRight", "ArrowDown", "ArrowDown", "ArrowDown"])
      press(key);
    expect(document.activeElement).toBe(square(3, 4));
    expect(said()).toBe("3 × 4");
    expect(grid().querySelectorAll('[aria-selected="true"]')).toHaveLength(12);
    press("End");
    press("PageDown");
    expect(said()).toBe("20 × 20");
    press("ArrowRight");
    expect(said()).toBe("20 × 20");
    press("Home");
    press("PageUp");
    press("ArrowLeft");
    expect(said()).toBe("1 × 1");
    press("ArrowDown");
    press("Enter");
    expect(onPick).toHaveBeenCalledWith({ cols: 1, rows: 2 });
  });

  it("sizes by a pointer only once it moves", () => {
    mount(vi.fn());
    act(() => square(1, 1).focus());
    press("ArrowRight");
    // Resting where the picker opened: the browser reports it, and the keyboard's size stays.
    pointAt(square(9, 7), 200, 150);
    pointAt(square(9, 7), 200, 150);
    expect(said()).toBe("2 × 1");
    // Moved onto another square.
    pointAt(square(9, 8), 200, 178);
    expect(said()).toBe("9 × 8");
  });
});
