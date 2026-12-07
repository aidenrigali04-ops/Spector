// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { CheckRecord } from "./check-record";
import { announceChecksChanged, useRecentChecks, type RecentChecks } from "./use-recent-checks";

vi.mock("next/navigation", () => ({ usePathname: () => "/checks" }));

const record = (id: string): CheckRecord => ({
  id,
  documentName: `${id}.pdf`,
  pasted: false,
  mode: "quick",
  state: "finished",
  startedAt: "2026-12-06T14:14:00.000Z",
  finishedAt: "2026-12-06T14:15:00.000Z",
  counts: null,
  summary: null,
});

let latest: RecentChecks;
function Harness() {
  const r = useRecentChecks();
  useEffect(() => {
    latest = r;
  });
  return null;
}

let root: Root | undefined;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.unstubAllGlobals();
});
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

describe("the Recent list after a delete", () => {
  it("refetches, and drops the deleted check at once", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ checks: [record("a"), record("b")] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    root = createRoot(document.body.appendChild(document.createElement("div")));
    act(() => root!.render(<Harness />));
    await flush();
    expect(latest.checks.map((c) => c.id)).toEqual(["a", "b"]);
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ checks: [record("b")] }), { status: 200 }));
    act(() => announceChecksChanged("a"));
    expect(latest.checks.map((c) => c.id)).toEqual(["b"]);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(latest.checks.map((c) => c.id)).toEqual(["b"]);
  });

  it("keeps no link to a deleted check even when the refetch fails", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ checks: [record("a"), record("b")] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    root = createRoot(document.body.appendChild(document.createElement("div")));
    act(() => root!.render(<Harness />));
    await flush();
    fetchMock.mockImplementation(async () => new Response("{}", { status: 503 }));
    act(() => announceChecksChanged("a"));
    await flush();
    expect(latest.failed).toBe(true);
    expect(latest.checks.map((c) => c.id)).toEqual(["b"]);
  });
});
