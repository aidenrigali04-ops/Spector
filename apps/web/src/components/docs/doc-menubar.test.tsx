// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Editor } from "@tiptap/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import type { DocUi } from "./commands";
import { DocMenubar } from "./doc-menubar";
import { focusNext, focusText } from "./focus-next";

/*
 * The keyboard after a menu closes: back in the text, unless another menu was opened first. Frames are drawn by hand
 * here, as slowly as on a busy computer. What's in the menus is packages/core/src/docs/menus.test.ts.
 */

let root: Root;
let frames: (() => void)[];
const ui = new Proxy({}, { get: () => () => null }) as DocUi;
const text = () => document.querySelector<HTMLElement>("[data-text]")!;
const frame = () => act(async () => frames.splice(0).forEach((run) => run()));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => frames.push(run));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root.render(
      <TooltipProvider>
        <DocMenubar editor={null} ui={ui} active onReturn={() => focusNext(() => text().focus())} />
        <div data-text="" tabIndex={0} />
      </TooltipProvider>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const trigger = (name: string) => [...document.querySelectorAll<HTMLElement>("[role=menubar] [role=menuitem]")].find((t) => t.textContent === name)!;
const press = (name: string) =>
  act(async () => {
    trigger(name).dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
    await new Promise((done) => setTimeout(done));
  });
const escape = () =>
  act(async () => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await new Promise((done) => setTimeout(done));
  });
const open = () => document.querySelectorAll("[role=menu]").length;

it("puts the keyboard back in the text once a menu closes", async () => {
  await press("File");
  expect(open()).toBe(1);
  await escape();
  expect(open()).toBe(0);
  await frame();
  await frame();
  expect(document.activeElement).toBe(text());
});

it("leaves a menu opened before it could, open", async () => {
  await press("File");
  await escape();
  await frame();
  await press("Format");
  expect(open()).toBe(1);
  await frame();
  await frame();
  expect(open()).toBe(1);
  expect(document.activeElement!.closest("[role=menu]")).not.toBeNull();
});

it("leaves a menu that already has the keyboard alone, when what closed before it hands the keyboard back late", async () => {
  await press("Format");
  focusNext(() => text().focus());
  await frame();
  expect(open()).toBe(1);
  expect(document.activeElement!.closest("[role=menu]")).not.toBeNull();
});

it("moves the keyboard to the text in that frame, not a frame later", () => {
  const waiting = frames.length;
  const desk = document.body.appendChild(document.createElement("div"));
  desk.dataset.docDesk = "";
  const dom = desk.appendChild(document.createElement("div"));
  dom.tabIndex = 0;
  desk.getBoundingClientRect = () => new DOMRect(0, 100, 800, 600);
  desk.scrollTop = 1_000;
  const caret = { top: 720, bottom: 740 };
  const view = { dom, hasFocus: () => document.activeElement === dom, focus: () => dom.focus(), state: { selection: { head: 1 } }, coordsAtPos: () => caret };
  focusText({ isDestroyed: false, view } as unknown as Editor);
  expect(document.activeElement).toBe(dom);
  expect(frames).toHaveLength(waiting);
  // The caret was 40 under the desk's foot: the desk moves that far, and a little more.
  expect(desk.scrollTop).toBe(1_045);
});

/*
 * Closed before its opening animation began, a menu stays on the page until that animation ends (Radix takes it for a
 * closing one). It's closed: a click that opens a menu meanwhile isn't a click outside it.
 */
describe("a menu closed as it was opening", () => {
  let animation: string;
  beforeEach(async () => {
    animation = "none";
    const real = window.getComputedStyle.bind(window);
    vi.stubGlobal("getComputedStyle", (el: Element, pseudo?: string) => {
      const style = real(el, pseudo);
      return el.getAttribute("role") === "menu" ? new Proxy(style, { get: (s, key) => (key === "animationName" ? animation : Reflect.get(s, key, s)) }) : style;
    });
    await press("Edit");
    animation = "menu-in";
    await escape();
    expect(document.querySelector("[role=menu]")?.getAttribute("data-state")).toBe("closed");
  });
  const opened = () => [...document.querySelectorAll("[role=menu][data-state=open]")].length;

  it.each(["Edit", "Format"])("doesn't close %s, opened before it's gone", async (name) => {
    await press(name);
    expect(trigger(name).dataset.state).toBe("open");
    expect(opened()).toBe(1);
  });

  it("still lets a second click on an open menu's name close it", async () => {
    await press("Edit");
    await press("Edit");
    expect(trigger("Edit").dataset.state).toBe("closed");
  });
});
