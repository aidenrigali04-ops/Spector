// @vitest-environment jsdom
import { Activity, act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * The return path (M1 Slice 7, Task 45): rows selected in a list are still selected when Back shows the list again
 * (Next keeps it in <Activity>), and gone when the list is visited afresh (a new bfcacheId), so a selection from
 * before never sits behind Delete.
 */

let visit = "visit-1";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ bfcacheId: visit, push: () => {}, replace: () => {} }),
  usePathname: () => "/clients",
}));

const { IndexStateProvider, useIndexSelection, useShownRows } = await import("./record-index");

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

const ROWS = [{ id: "c1" }, { id: "c2" }, { id: "c3" }];
let select: (ids: Set<string>) => void = () => {};

function Rows() {
  useShownRows(ROWS, ROWS.length);
  const selection = useIndexSelection();
  useEffect(() => {
    select = selection.select;
  });
  return <output data-count>{selection.count}</output>;
}

const list = (mode: "visible" | "hidden") => (
  <Activity mode={mode}>
    <IndexStateProvider query={{ view: "all" }} noun={["client", "clients"]}>
      <Rows />
    </IndexStateProvider>
  </Activity>
);
const count = () => document.querySelector("[data-count]")?.textContent;

function mountList() {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(list("visible")));
  act(() => select(new Set(["c1", "c2"])));
  expect(count()).toBe("2");
}

describe("a list's selection on the way back", () => {
  it("stays when Back shows the same visit", () => {
    mountList();
    act(() => root!.render(list("hidden")));
    act(() => root!.render(list("visible")));
    expect(count()).toBe("2");
  });

  it("is gone on a fresh visit", () => {
    mountList();
    act(() => root!.render(list("hidden")));
    visit = "visit-2";
    act(() => root!.render(list("visible")));
    expect(count()).toBe("0");
  });
});
