// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { navItems } from "@/components/shell/nav";
import type { CheckRecord } from "@/lib/check-record";
import { CHECKS_OFF_COPY } from "@/lib/check-session";
import { HistoryList, HistoryScreen } from "./history-list";

vi.mock("next/navigation", () => ({ usePathname: () => "/checks" }));

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

function mount(ui: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}

const zero = { Verified: 0, "Needs review": 0, "Not found": 0, Mismatch: 0, Unchecked: 0, "Not finished": 0 };
const record = (id: string, extra: Partial<CheckRecord> = {}): CheckRecord => ({
  id,
  documentName: `${id}.pdf`,
  pasted: false,
  mode: "quick",
  state: "finished",
  startedAt: "2026-12-06T14:14:00.000Z",
  finishedAt: "2026-12-06T14:15:00.000Z",
  counts: { ...zero, Verified: 2 },
  summary: "2 citations: 2 verified",
  ...extra,
});

const rows = () => [...document.querySelectorAll("main ul > li, ul > li")].filter((li) => li.querySelector("a[href^='/checks/']"));

describe("HistoryList", () => {
  it("lists rows newest first, each a link to its check", () => {
    mount(
      <HistoryList
        checksOn
        checks={[record("older", { startedAt: "2026-12-05T09:00:00.000Z" }), record("newer", { startedAt: "2026-12-06T14:14:00.000Z" })]}
      />,
    );
    expect(document.querySelectorAll("ul")).toHaveLength(1);
    const links = rows().map((li) => li.querySelector("a")!);
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/checks/newer", "/checks/older"]);
    expect(links[0]!.textContent).toContain("newer.pdf");
    expect(links[0]!.textContent).toContain("Finished");
    expect(links[0]!.textContent).toContain("Quick");
    expect(links[0]!.textContent).toMatch(/Dec 6, 2026, \d{1,2}:\d{2} (AM|PM)/);
    expect(links[0]!.textContent).toContain("2 citations: 2 verified");
  });

  it("shows a stopped row's word, an icon and its unfinished count", () => {
    mount(<HistoryList checksOn checks={[record("s", { state: "stopped", counts: { ...zero, Verified: 1, "Not finished": 1 } })]} />);
    const row = rows()[0]!;
    expect(row.textContent).toContain("Stopped");
    expect(row.querySelector("svg")).not.toBeNull();
    expect(row.textContent).toContain("1 not finished");
  });

  it("shows a running row as Checking, In progress", () => {
    mount(<HistoryList checksOn checks={[record("r", { state: "running", finishedAt: null, counts: null, summary: null, mode: "thorough" })]} />);
    const row = rows()[0]!;
    expect(row.textContent).toContain("Checking");
    expect(row.textContent).toContain("In progress");
    expect(row.textContent).toContain("Thorough");
  });

  it("says nothing more for a stopped check with no citations", () => {
    mount(<HistoryList checksOn checks={[record("g", { state: "not_finished", counts: null, summary: "" })]} />);
    expect(rows()[0]!.textContent).toContain("Not finished");
    expect(rows()[0]!.textContent).not.toContain("No case citations found");
  });

  it("has an empty state with a New check button", () => {
    mount(<HistoryList checksOn checks={[]} />);
    expect(document.body.textContent).toContain("Checks you run appear here.");
    expect([...document.querySelectorAll("a")].find((a) => a.textContent?.trim() === "New check")?.getAttribute("href")).toBe("/");
  });

  it("says checks aren't open when they are off", () => {
    mount(<HistoryList checksOn={false} checks={[]} />);
    expect(document.body.textContent).toContain(CHECKS_OFF_COPY);
  });

  it("says where checks are kept", () => {
    mount(<HistoryList checksOn checks={[record("a")]} />);
    expect(document.body.textContent).toContain("Kept on this computer. The latest 50 checks.");
  });
});

describe("History when the list can't load (fix round 1)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("says it is loading, busy, while the list loads", () => {
    mount(<HistoryList checksOn checks={[]} ready={false} />);
    expect(document.body.textContent).toContain("Loading checks");
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(document.body.textContent).not.toContain("Checks you run appear here.");
  });

  it("says it couldn't load, with Try again, and never the empty state", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: "History couldn't be read." }), { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    mount(<HistoryScreen checksOn />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(document.body.textContent).toContain("Couldn't load your checks.");
    expect(document.body.textContent).not.toContain("Checks you run appear here.");
    const again = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Try again")!;
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ checks: [record("back")] }), { status: 200 }));
    await act(async () => {
      again.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(rows()[0]!.textContent).toContain("back.pdf");
  });

  it("treats a network failure the same way", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    mount(<HistoryScreen checksOn />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(document.body.textContent).toContain("Couldn't load your checks.");
  });
});

describe("History in the nav", () => {
  it("is listed right under New check only when checks are on and there is a store", () => {
    expect(navItems({ checksOn: false, history: true }).some((i) => i.label === "History")).toBe(false);
    expect(navItems({ checksOn: true, history: false }).some((i) => i.label === "History")).toBe(false);
    const items = navItems({ checksOn: true, history: true });
    expect(items[0]).toMatchObject({ href: "/checks", label: "History", place: "main", group: "main", built: true });
  });
});
