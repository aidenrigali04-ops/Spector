// @vitest-environment jsdom
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { KeepsPress } from "./early";

/*
 * A page the server drew, before its scripts are here. The browser runs the lines that come with it as the page
 * arrives; jsdom doesn't run a script set as HTML, so `arrive` does.
 */

let root: Root | undefined;
const asked = vi.fn<(what: string) => void>();
const elsewhere = vi.fn();

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  window.spectorAsleep?.stop.abort();
  delete window.spectorAsleep;
  document.body.replaceChildren();
});

const page = (
  <KeepsPress>
    <button type="button" onClick={() => asked("first")}>
      <span>First example</span>
    </button>
    <button type="button" onClick={() => asked("second")}>
      Second example
    </button>
    <a href="#trial">Start free trial</a>
  </KeepsPress>
);

function arrive() {
  const box = document.createElement("div");
  box.innerHTML = renderToString(page);
  const outside = document.createElement("button");
  outside.type = "button";
  outside.addEventListener("click", elsewhere);
  document.body.append(box, outside);
  const script = box.querySelector("script");
  if (script) new Function(script.textContent)();
  return { box, outside };
}
const wake = async (box: HTMLElement) => {
  const faults: unknown[] = [];
  await act(async () => {
    root = hydrateRoot(box, page, { onRecoverableError: (e) => faults.push(e) });
  });
  expect(faults).toEqual([]);
};
const button = (box: HTMLElement, at: number) => box.querySelectorAll("button")[at]!;

it("presses the button again once the page is awake, and once", async () => {
  const { box } = arrive();
  button(box, 0).querySelector("span")!.click();
  expect(asked).not.toHaveBeenCalled();
  await wake(box);
  expect(asked.mock.calls).toEqual([["first"]]);
  // From here a press goes straight to its button.
  act(() => button(box, 1).click());
  expect(asked.mock.calls).toEqual([["first"], ["second"]]);
  expect(window.spectorAsleep).toBeUndefined();
});

it("keeps the last press when there were several", async () => {
  const { box } = arrive();
  button(box, 0).click();
  button(box, 0).click();
  button(box, 1).click();
  await wake(box);
  expect(asked.mock.calls).toEqual([["second"]]);
});

it("does nothing by itself when nothing was pressed, and leaves links and the rest of the page alone", async () => {
  const { box, outside } = arrive();
  const link = box.querySelector("a")!;
  const followed = vi.fn();
  link.addEventListener("click", followed);
  link.click();
  outside.click();
  expect(followed).toHaveBeenCalledOnce();
  expect(elsewhere).toHaveBeenCalledOnce();
  await wake(box);
  expect(asked).not.toHaveBeenCalled();
});

it("brings no script to a page opened from another one: it's awake from the start", () => {
  const box = document.createElement("div");
  document.body.append(box);
  act(() => {
    root = createRoot(box);
    root.render(page);
  });
  expect(box.querySelector("script")).toBeNull();
  expect(box.querySelector("[data-asleep]")).toBeNull();
  act(() => button(box, 0).click());
  expect(asked.mock.calls).toEqual([["first"]]);
});
