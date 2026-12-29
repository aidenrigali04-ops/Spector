// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import type { DocUi } from "./commands";
import { DocMenubar } from "./doc-menubar";
import { focusNext } from "./focus-next";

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
