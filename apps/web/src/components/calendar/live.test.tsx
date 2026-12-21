// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Live updates (M2, Slice 6): the calendar reads its view again when the version it asks for changes, and not while
 * the person is in the middle of something or the tab is out of sight.
 */

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const { useLiveCalendar } = await import("./live");

let version = "v1";
let asked = 0;
let visible = true;
let root: Root | undefined;
let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (visible ? "visible" : "hidden") });
});
beforeEach(() => {
  vi.clearAllMocks();
  version = "v1";
  asked = 0;
  visible = true;
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    asked += 1;
    return new Response(JSON.stringify({ version }));
  });
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
  vi.restoreAllMocks();
});

function Live({ busy }: { busy: boolean }) {
  useLiveCalendar(busy);
  return null;
}
const tick = () => new Promise((r) => setTimeout(r, 0));
async function render(busy = false) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<Live busy={busy} />);
    await tick();
  });
}
/** The tab comes back into view: it asks at once, as it does every 20 seconds. */
const back = () =>
  act(async () => {
    window.dispatchEvent(new Event("focus"));
    await tick();
    await tick();
  });

describe("live updates", () => {
  it("read the view again when the version changes, and only then", async () => {
    await render();
    expect(asked).toBe(1);
    await back();
    expect(refresh).not.toHaveBeenCalled();
    version = "v2";
    await back();
    expect(refresh).toHaveBeenCalledTimes(1);
    await back();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("wait while the person is busy, then read what changed meanwhile", async () => {
    await render(true);
    version = "v2";
    await back();
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => {
      root!.render(<Live busy={false} />);
      await tick();
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("wait out a drag on the grid, and read the change at the next ask", async () => {
    await render();
    const grid = document.createElement("div");
    grid.setAttribute("data-calendar-hold", "");
    document.body.append(grid);
    version = "v2";
    await back();
    expect(refresh).not.toHaveBeenCalled();
    grid.remove();
    await back();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("don't ask from a tab out of sight", async () => {
    await render();
    visible = false;
    version = "v2";
    await back();
    expect(asked).toBe(1);
    expect(refresh).not.toHaveBeenCalled();
  });
});
