// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { useDayOfMonth } from "./use-day-of-month";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => vi.useRealTimers());

function Day() {
  return <span>{useDayOfMonth() ?? "none"}</span>;
}

describe("useDayOfMonth (the rail's Calendar logo)", () => {
  it("is today's date in the browser, not a sample date", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 2, 23, 9));
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() => root.render(<Day />));
    expect(host.textContent).toBe("23");
    act(() => root.unmount());
  });

  it("is nothing while rendering on the server, whose clock and time zone aren't the reader's", () => {
    expect(renderToString(<Day />)).toContain("none");
  });
});
