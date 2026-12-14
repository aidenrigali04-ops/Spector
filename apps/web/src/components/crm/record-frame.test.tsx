// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * A record's frame (M1 Slice 7, Task 46): on a phone it stacks with what's going on first — who they are, then the
 * tabs, then About and the connected cards — and the page reads in that order at every width, so a screen reader
 * hears the main content before the details. From 760 pixels a grid puts who they are and About in the left column.
 */

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {}, back: () => {} }) }));

const { RecordFrame } = await import("./record-frame");

let container: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("a record's frame", () => {
  it("reads who they are, then the tabs, then About, then what they're connected to", () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <RecordFrame identity={<h1>Acme Corp</h1>} details={<section>About this client</section>} connected={<section>Matters</section>}>
          <div role="tablist">Overview</div>
        </RecordFrame>,
      ),
    );
    const text = container.textContent ?? "";
    const at = (s: string) => text.indexOf(s);
    expect(at("Acme Corp")).toBeGreaterThanOrEqual(0);
    expect(at("Acme Corp")).toBeLessThan(at("Overview"));
    expect(at("Overview")).toBeLessThan(at("About this client"));
    expect(at("About this client")).toBeLessThan(at("Matters"));
  });
});
