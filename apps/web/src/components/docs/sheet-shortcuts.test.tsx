// @vitest-environment jsdom
import { SHORTCUTS } from "@spector/core/docs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * The app's Keyboard shortcuts sheet (?) on a document: a Documents group, made from Docs' one shortcut
 * table, first; its keys as this computer names them, with the table's own keys off a Mac where main's
 * names for the Mac's don't give them (Redo is Ctrl+Y, not Ctrl+Shift+Z).
 */

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const { DOCUMENT_SHORTCUTS } = await import("./sheet-shortcuts");
const { keyName, shortcutGroupsFor } = await import("../shell/shortcuts");
const { ShortcutsDialog } = await import("../shell/shortcuts-dialog");

const DOC = "/docs/0b3d4c4e-5a6f-4b7c-8d9e-0f1a2b3c4d5e";
// Ask Spector is off in places, so it's only on Docs' own list.
const KEYED = SHORTCUTS.filter((s) => s.keys && s.id !== "ask_spector");
const item = (label: string) => DOCUMENT_SHORTCUTS.items.find((i) => i.does === label);

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  pathname = "/";
  Object.defineProperty(navigator, "platform", { value: "", configurable: true });
});

function mount(ui: React.ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(ui));
}

const keysShown = (label: string) =>
  [...document.querySelectorAll("[data-shortcut-group=Documents] [data-shortcut]")]
    .find((row) => row.querySelector("span")?.textContent === label)
    ?.querySelector("[data-keys]")?.textContent;

describe("the Documents group of the shortcuts sheet", () => {
  it("has every command with keys in Docs' table, once, by its label", () => {
    expect(DOCUMENT_SHORTCUTS.title).toBe("Documents");
    expect(DOCUMENT_SHORTCUTS.items.map((i) => i.does)).toEqual(KEYED.map((s) => s.label));
    expect(new Set(DOCUMENT_SHORTCUTS.items.map((i) => i.does)).size).toBe(KEYED.length);
  });

  it("writes the Mac's keys key by key, as main's sheet does", () => {
    expect(item("Bold")?.keys).toEqual([["⌘", "B"]]);
    expect(item("Heading 1")?.keys).toEqual([["⌘", "⌥", "1"]]);
    expect(item("Numbered list")?.keys).toEqual([["⌘", "⇧", "7"]]);
    expect(item("Clear formatting")?.keys).toEqual([["⌘", "\\"]]);
    expect(item("Page break")?.keys).toEqual([["⌘", "Enter"]]);
    expect(item("Search the menus")?.keys).toEqual([["⌥", "/"]]);
  });

  it("carries the table's own keys off a Mac where the Mac's, renamed, aren't them", () => {
    expect(item("Redo")?.other).toEqual([["Ctrl", "Y"]]);
    expect(item("Strikethrough")?.other).toEqual([["Alt", "Shift", "5"]]);
    expect(item("Find and replace")?.other).toEqual([["Ctrl", "H"]]);
    for (const s of KEYED) {
      const it = item(s.label)!;
      const renamed = it.keys.map((combo) => combo.map((key) => keyName(key, false)).join("+"));
      const own = it.other?.map((combo) => combo.join("+")) ?? renamed;
      expect(own, s.id).toEqual([s.keys!.other]);
      if (it.other) expect(renamed, s.id).not.toEqual([s.keys!.other]);
    }
  });

  it("is for a document's page: first there, and nowhere else", () => {
    expect(shortcutGroupsFor(DOC).map((g) => g.title)).toEqual([
      "Documents",
      "Anywhere",
      "Lists",
      "Board",
      "Agreement",
      "Calendar",
      "Calendar search",
    ]);
    for (const path of ["/docs", "/docs/trash", "/docs/a/b", "/clients", "/"])
      expect(
        shortcutGroupsFor(path).map((g) => g.title),
        path,
      ).not.toContain("Documents");
  });

  it("shows Redo as Ctrl+Y off a Mac, and ⌘⇧Z on one", () => {
    pathname = DOC;
    mount(<ShortcutsDialog open onOpenChange={() => {}} />);
    expect(keysShown("Redo")).toBe("CtrlY");
    expect(keysShown("Bold")).toBe("CtrlB");
    expect(keysShown("Strikethrough")).toBe("AltShift5");
    act(() => root!.unmount());
    root = null;
    Object.defineProperty(navigator, "platform", { value: "MacIntel", configurable: true });
    mount(<ShortcutsDialog open onOpenChange={() => {}} />);
    expect(keysShown("Redo")).toBe("⌘⇧Z");
    expect(keysShown("Strikethrough")).toBe("⌘⇧X");
  });
});
