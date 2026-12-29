// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ARTICLES } from "./articles";
import { cardOf } from "./cards";
import { ASKED_FIRST } from "./help-page";
import { HelpLookup } from "./lookup";

const opened = vi.fn<(path: string) => void>();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: opened }) }));

let root: Root;
let box: HTMLElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom loads no pictures.
  HTMLImageElement.prototype.decode = () => Promise.resolve();
});
beforeEach(() => {
  opened.mockClear();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  act(() => root.render(<HelpLookup cards={ARTICLES.map(cardOf)} first={ASKED_FIRST} />));
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});

const field = () => box.querySelector("input")!;
const type = (words: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), words);
  field().dispatchEvent(new Event("input", { bubbles: true }));
};
const enter = () => box.querySelector("form")!.requestSubmit();
const firstListed = () => box.querySelector(".help-found a")!.getAttribute("href");

it("opens the answer to the words in the box, though the list hasn't caught up with them", () => {
  const before = firstListed();
  act(() => {
    type("my client needs to sign");
    // Still the answers from before the words.
    expect(firstListed()).toBe(before);
    enter();
  });
  expect(opened.mock.calls).toEqual([["/help/get-an-agreement-signed"]]);
  expect(firstListed()).toBe("/help/get-an-agreement-signed");
});

it("opens the answer that was looked at last, and none when nothing answers", () => {
  act(() => type("client"));
  const second = box.querySelectorAll<HTMLAnchorElement>(".help-found a")[1]!;
  act(() => second.focus());
  act(enter);
  expect(opened.mock.calls).toEqual([[second.getAttribute("href")]]);
  act(() => type("zzyzx"));
  act(enter);
  expect(opened).toHaveBeenCalledTimes(1);
});
