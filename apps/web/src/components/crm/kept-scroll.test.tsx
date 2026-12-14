// @vitest-environment jsdom
import { Activity, act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * The return path (M1 Slice 7, Task 45). Next keeps the last pages in React's <Activity>: hidden, a scroller loses its
 * place (the browser resets a display: none box's scroll; jsdom doesn't, so the tests do it). Back shows the same
 * visit again; a fresh visit (the rail, a link) has a new bfcacheId.
 */

let visit = "visit-1";
vi.mock("next/navigation", () => ({ useRouter: () => ({ bfcacheId: visit }) }));

const { useKeptScroll } = await import("./kept-scroll");

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  visit = "visit-1";
});

function Table() {
  const ref = useRef<HTMLDivElement>(null);
  useKeptScroll(ref);
  return <div ref={ref} data-scroller />;
}

const scroller = () => document.querySelector<HTMLElement>("[data-scroller]")!;
const page = (mode: "visible" | "hidden") => (
  <Activity mode={mode}>
    <Table />
  </Activity>
);

function leaveAndReturn() {
  act(() => root!.render(page("hidden")));
  // What the browser does to a hidden box.
  scroller().scrollTop = 0;
  scroller().scrollLeft = 0;
  act(() => root!.render(page("visible")));
}

describe("a list's place on the way back", () => {
  it("returns to where it was scrolled when Back shows the same visit", () => {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root!.render(page("visible")));
    scroller().scrollTop = 480;
    scroller().scrollLeft = 120;
    leaveAndReturn();
    expect([scroller().scrollTop, scroller().scrollLeft]).toEqual([480, 120]);
  });

  it("starts at the top on a fresh visit", () => {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root!.render(page("visible")));
    scroller().scrollTop = 480;
    act(() => root!.render(page("hidden")));
    scroller().scrollTop = 0;
    visit = "visit-2";
    act(() => root!.render(page("visible")));
    expect(scroller().scrollTop).toBe(0);
  });
});
