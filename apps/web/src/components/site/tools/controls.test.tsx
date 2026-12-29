// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { NumberBox } from "./controls";

let root: Root;
const changed = vi.fn<(n: number) => void>();

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.clearAllMocks();
});

function draw(): HTMLInputElement {
  const at = document.body.appendChild(document.createElement("div"));
  root = createRoot(at);
  act(() => root.render(<NumberBox kind="target" label="Your target for the year" value={1800} onChange={changed} />));
  return at.querySelector("input")!;
}
/** Types over what's selected, as a keyboard does. */
function type(box: HTMLInputElement, text: string) {
  const next = box.value.slice(0, box.selectionStart!) + text + box.value.slice(box.selectionEnd!);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, next);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const frame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));

it("a number typed the moment the box is reached takes the old one's place", async () => {
  const box = draw();
  expect(box.value).toBe("1,800");
  act(() => box.focus());
  expect([box.value, box.selectionStart, box.selectionEnd]).toEqual(["1800", 0, 4]);
  type(box, "2300");
  expect(changed).toHaveBeenLastCalledWith(2300);
  // The frame after doesn't select what was typed, or the next key would wipe it.
  await frame();
  expect(box.value).toBe("2300");
  expect(box.selectionStart).toBe(box.selectionEnd);
});

it("the number is still selected after a press has put the caret in it", async () => {
  const box = draw();
  act(() => box.focus());
  box.setSelectionRange(2, 2);
  await frame();
  expect([box.selectionStart, box.selectionEnd]).toEqual([0, 4]);
});

it("a number typed before the page was awake and left is done with: the next one takes its place", () => {
  const box = draw();
  // KeepsEarly types it again, though they've moved on.
  type(Object.assign(box, { selectionStart: 0, selectionEnd: 5 }), "2300");
  expect(changed).toHaveBeenLastCalledWith(2300);
  act(() => box.focus());
  expect([box.selectionStart, box.selectionEnd]).toEqual([0, 4]);
});
