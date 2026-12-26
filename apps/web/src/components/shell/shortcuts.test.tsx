// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Keyboard shortcuts (M1 Slice 7, Task 44): ? opens the sheet anywhere but a field, and the sheet lists what the
 * keys do, the page's own group first.
 */

let pathname = "/dashboard";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const { ShortcutsDialog, useShortcutsKey } = await import("./shortcuts-dialog");
const { SHORTCUTS } = await import("./shortcuts");

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  pathname = "/dashboard";
  Object.defineProperty(navigator, "platform", { value: "", configurable: true });
});

function mount(ui: React.ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(ui));
  return container;
}

function KeyProbe({ onOpen }: { onOpen: () => void }) {
  useShortcutsKey(onOpen);
  return <input aria-label="Name" />;
}

const press = (target: EventTarget, init: KeyboardEventInit) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });

const groups = () => [...document.querySelectorAll("[data-shortcut-group]")].map((g) => g.getAttribute("data-shortcut-group"));

describe("Keyboard shortcuts", () => {
  it("opens on ?, but not while typing in a field or with a modifier", () => {
    const onOpen = vi.fn();
    const container = mount(<KeyProbe onOpen={onOpen} />);
    press(document.body, { key: "?", shiftKey: true });
    expect(onOpen).toHaveBeenCalledTimes(1);
    press(container.querySelector("input")!, { key: "?", shiftKey: true });
    press(document.body, { key: "?", shiftKey: true, metaKey: true });
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("doesn't open while typing in anything editable, however it's marked", () => {
    const onOpen = vi.fn();
    const container = mount(<KeyProbe onOpen={onOpen} />);
    for (const value of ["", "true", "plaintext-only"]) {
      const editor = document.createElement("div");
      editor.setAttribute("contenteditable", value);
      const inside = document.createElement("span");
      editor.append(inside);
      container.append(editor);
      press(inside, { key: "?", shiftKey: true });
    }
    expect(onOpen).not.toHaveBeenCalled();
    const off = document.createElement("div");
    off.setAttribute("contenteditable", "false");
    container.append(off);
    press(off, { key: "?", shiftKey: true });
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("lists every group, with the page's own first", () => {
    pathname = "/clients";
    mount(<ShortcutsDialog open onOpenChange={() => {}} />);
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("Keyboard shortcuts");
    expect(groups()).toEqual(["Lists", "Anywhere", "Board", "Agreement", "Calendar", "Calendar search"]);
    expect(document.body.textContent).toContain("Select the row");
    expect(document.body.textContent).toContain("Move the matter one stage");
  });

  it("puts the board's keys first on the board, and Anywhere first elsewhere", () => {
    pathname = "/matters";
    mount(<ShortcutsDialog open onOpenChange={() => {}} />);
    expect(groups()).toEqual(["Board", "Anywhere", "Lists", "Agreement", "Calendar", "Calendar search"]);
    act(() => root!.unmount());
    pathname = "/docs";
    root = null;
    mount(<ShortcutsDialog open onOpenChange={() => {}} />);
    expect(groups()).toEqual(["Anywhere", "Lists", "Board", "Agreement", "Calendar", "Calendar search"]);
    act(() => root!.unmount());
    pathname = "/calendar";
    root = null;
    mount(<ShortcutsDialog open onOpenChange={() => {}} />);
    expect(groups()).toEqual(["Calendar", "Anywhere", "Lists", "Board", "Agreement", "Calendar search"]);
    const calendar = [...document.querySelectorAll("[data-shortcut]")].slice(0, 15).map((r) => r.textContent);
    expect(calendar).toEqual([
      "TodayT",
      "The next day, week or monthJor→",
      "The one beforeKor←",
      "DayD",
      "WeekW",
      "MonthM",
      "YearY",
      "ScheduleA",
      "4 days, or 3 on a phoneX",
      "Search the calendar/",
      "New eventC",
      "Edit the open eventE",
      "Delete the open eventDelete",
      "Close the event, or drop a dragEsc",
      expect.any(String),
    ]);
  });

  it("shows Messages' keys on its own pages only, before the rest", () => {
    for (const path of ["/messages", "/messages/threads"]) {
      pathname = path;
      mount(<ShortcutsDialog open onOpenChange={() => {}} />);
      expect(groups().slice(0, 2)).toEqual(["Messages", "Anywhere"]);
      expect(document.querySelector('[data-shortcut-group="Messages"]')!.textContent).toContain("New messageCtrlN");
      act(() => root!.unmount());
      root = null;
    }
  });

  it("names the keys as this computer does: ⌘ on a Mac, Ctrl elsewhere", () => {
    mount(<ShortcutsDialog open onOpenChange={() => {}} />);
    const search = () => [...document.querySelectorAll("[data-shortcut]")].find((r) => r.textContent?.includes("Search Spector"))?.querySelector("[data-keys]")?.textContent;
    expect(search()).toBe("CtrlK");
    act(() => root!.unmount());
    root = null;
    Object.defineProperty(navigator, "platform", { value: "MacIntel", configurable: true });
    mount(<ShortcutsDialog open onOpenChange={() => {}} />);
    expect(search()).toBe("⌘K");
  });

  it("has a line for every shortcut the code lists, and only those", () => {
    mount(<ShortcutsDialog open onOpenChange={() => {}} />);
    expect(document.querySelectorAll("[data-shortcut]").length).toBe(SHORTCUTS.reduce((n, g) => n + g.items.length, 0));
  });
});
