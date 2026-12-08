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

const zero = {
  Verified: 0,
  "Needs review": 0,
  "Not found": 0,
  Mismatch: 0,
  Unchecked: 0,
  "Not finished": 0,
};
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

const rows = () =>
  [...document.querySelectorAll("main ul > li, ul > li")].filter((li) =>
    li.querySelector("a[href^='/checks/']"),
  );

describe("HistoryList", () => {
  it("lists rows newest first, each a link to its check", () => {
    mount(
      <HistoryList
        checksOn
        checks={[
          record("older", { startedAt: "2026-12-05T09:00:00.000Z" }),
          record("newer", { startedAt: "2026-12-06T14:14:00.000Z" }),
        ]}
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
    mount(
      <HistoryList
        checksOn
        checks={[
          record("s", { state: "stopped", counts: { ...zero, Verified: 1, "Not finished": 1 } }),
        ]}
      />,
    );
    const row = rows()[0]!;
    expect(row.textContent).toContain("Stopped");
    expect(row.querySelector("svg")).not.toBeNull();
    expect(row.textContent).toContain("1 not finished");
  });

  it("shows a running row as Checking, In progress", () => {
    mount(
      <HistoryList
        checksOn
        checks={[
          record("r", {
            state: "running",
            finishedAt: null,
            counts: null,
            summary: null,
            mode: "thorough",
          }),
        ]}
      />,
    );
    const row = rows()[0]!;
    expect(row.textContent).toContain("Checking");
    expect(row.textContent).toContain("In progress");
    expect(row.textContent).toContain("Thorough");
  });

  it("says nothing more for a stopped check with no citations", () => {
    mount(
      <HistoryList
        checksOn
        checks={[record("g", { state: "not_finished", counts: null, summary: "" })]}
      />,
    );
    expect(rows()[0]!.textContent).toContain("Not finished");
    expect(rows()[0]!.textContent).not.toContain("No case citations found");
  });

  it("has an empty state with a New check button", () => {
    mount(<HistoryList checksOn checks={[]} />);
    expect(document.body.textContent).toContain("Checks you run appear here.");
    expect(
      [...document.querySelectorAll("a")]
        .find((a) => a.textContent?.trim() === "New check")
        ?.getAttribute("href"),
    ).toBe("/");
  });

  it("says checks aren't open when they are off", () => {
    mount(<HistoryList checksOn={false} checks={[]} />);
    expect(document.body.textContent).toContain(CHECKS_OFF_COPY);
  });

  it("says where checks are kept", () => {
    mount(<HistoryList checksOn checks={[record("a")]} />);
    expect(document.body.textContent).toContain(
      "Kept on this computer for 30 days. The latest 50 checks.",
    );
  });

  it("says the retention it is given, in days", () => {
    mount(<HistoryList checksOn checks={[record("a")]} retentionDays={7} />);
    expect(document.body.textContent).toContain(
      "Kept on this computer for 7 days. The latest 50 checks.",
    );
    act(() => root?.unmount());
    mount(<HistoryList checksOn checks={[record("a")]} retentionDays={1} />);
    expect(document.body.textContent).toContain(
      "Kept on this computer for 1 day. The latest 50 checks.",
    );
  });
});

describe("deleting a check from History", () => {
  afterEach(() => vi.unstubAllGlobals());

  const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  const buttonByText = (root: ParentNode, text: string) =>
    [...root.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
  const dialog = () => document.querySelector('[role="dialog"]');

  /** GET lists `checks`; DELETE answers with `deleteAnswers` in turn (the last repeats). */
  function serve(checks: CheckRecord[], ...deleteAnswers: Array<[number, unknown?]>) {
    const calls: string[] = [];
    let n = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        calls.push(`DELETE ${url}`);
        const [status, body] = deleteAnswers[Math.min(n++, deleteAnswers.length - 1)]!;
        return status === 204
          ? new Response(null, { status })
          : new Response(JSON.stringify(body ?? {}), { status });
      }
      // The server always says whose each check is; these are the viewer's.
      return new Response(JSON.stringify({ checks: checks.map((c) => ({ mine: true, ...c })) }), {
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    return calls;
  }

  async function open(id: string) {
    const row = rows().find((li) => li.querySelector(`a[href="/checks/${id}"]`))!;
    act(() => buttonByText(row, "Delete")!.click());
    await flush();
    return row;
  }

  it("puts a quiet Delete on each finished or stopped row, never on a running one", async () => {
    serve([
      record("done"),
      record("halted", { state: "stopped" }),
      record("live", { state: "running", finishedAt: null, counts: null, summary: null }),
    ]);
    mount(<HistoryScreen checksOn />);
    await flush();
    const has = (id: string) =>
      buttonByText(
        rows().find((li) => li.querySelector(`a[href="/checks/${id}"]`))!,
        "Delete",
      ) !== undefined;
    expect([has("done"), has("halted"), has("live")]).toEqual([true, true, false]);
    // A quiet action: no primary button in a row, and the row's link is still the whole link.
    expect(rows()[0]!.querySelector("button")!.className).not.toContain("bg-cta");
  });

  it("asks first, in the plan's words, with Delete and Cancel", async () => {
    const calls = serve([record("a")], [204]);
    mount(<HistoryScreen checksOn />);
    await flush();
    await open("a");
    const d = dialog()!;
    expect(d.textContent).toContain("Delete this check?");
    expect(d.textContent).toContain(
      "The brief's text and its results are removed from this computer. This can't be undone.",
    );
    expect(buttonByText(d, "Delete")).toBeDefined();
    expect(buttonByText(d, "Cancel")).toBeDefined();
    expect(calls).toEqual([]);
  });

  it("Cancel deletes nothing and returns focus to that row's Delete", async () => {
    const calls = serve([record("a"), record("b")], [204]);
    mount(<HistoryScreen checksOn />);
    await flush();
    const row = await open("a");
    act(() => buttonByText(dialog()!, "Cancel")!.click());
    await flush();
    expect(dialog()).toBeNull();
    expect(calls).toEqual([]);
    expect(rows()).toHaveLength(2);
    expect(document.activeElement).toBe(buttonByText(row, "Delete"));
  });

  it("deletes, removes the row, and returns focus to the list", async () => {
    const calls = serve(
      [
        record("a", { startedAt: "2026-12-06T10:00:00.000Z" }),
        record("b", { startedAt: "2026-12-05T10:00:00.000Z" }),
      ],
      [204],
    );
    mount(<HistoryScreen checksOn />);
    await flush();
    await open("a");
    act(() => buttonByText(dialog()!, "Delete")!.click());
    await flush();
    await flush();
    expect(calls).toEqual(["DELETE /api/checks/a"]);
    expect(dialog()).toBeNull();
    expect(rows().map((li) => li.querySelector("a")!.getAttribute("href"))).toEqual(["/checks/b"]);
    // Focus lands on the row that took its place, never on the page body.
    expect(document.activeElement).toBe(rows()[0]!.querySelector("a"));
  });

  it("shows the empty state, focused, after the last check goes", async () => {
    serve([record("only")], [204]);
    mount(<HistoryScreen checksOn />);
    await flush();
    await open("only");
    act(() => buttonByText(dialog()!, "Delete")!.click());
    await flush();
    await flush();
    expect(document.body.textContent).toContain("Checks you run appear here.");
    expect(document.activeElement).not.toBe(document.body);
    expect(document.querySelector("main, [data-page-body]")!.contains(document.activeElement)).toBe(
      true,
    );
  });

  it("Escape closes the dialog when idle, and deletes nothing", async () => {
    const calls = serve([record("a")], [204]);
    mount(<HistoryScreen checksOn />);
    await flush();
    const row = await open("a");
    act(
      () =>
        void dialog()!.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        ),
    );
    await flush();
    expect(dialog()).toBeNull();
    expect(calls).toEqual([]);
    expect(document.activeElement).toBe(buttonByText(row, "Delete"));
  });

  it("a double click on the confirm sends one request", async () => {
    const calls = serve([record("a")], [204]);
    mount(<HistoryScreen checksOn />);
    await flush();
    await open("a");
    const confirm = buttonByText(dialog()!, "Delete")!;
    act(() => {
      confirm.click();
      confirm.click();
    });
    await flush();
    await flush();
    expect(calls).toEqual(["DELETE /api/checks/a"]);
  });

  it("shows progress while deleting: Deleting…, both buttons off, not dismissable, announced", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        await gate;
        return new Response(null, { status: 204 });
      }
      return new Response(JSON.stringify({ checks: [record("a", { mine: true })] }), {
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    mount(<HistoryScreen checksOn />);
    await flush();
    await open("a");
    act(() => buttonByText(dialog()!, "Delete")!.click());
    await flush();
    const d = dialog()!;
    const confirm = buttonByText(d, "Deleting…")!;
    expect(confirm.disabled).toBe(true);
    expect(buttonByText(d, "Cancel")!.disabled).toBe(true);
    expect(d.querySelector('[role="status"]')?.textContent).toBe("Deleting");
    // Escape does not close it, and a second click sends nothing more.
    act(() => void d.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await flush();
    expect(dialog()).not.toBeNull();
    act(() => confirm.click());
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(1);
    await act(async () => {
      release();
      await new Promise((r) => setTimeout(r, 0));
    });
    await flush();
    expect(dialog()).toBeNull();
    expect(rows()).toHaveLength(0);
  });

  it("on 503 keeps the row and the dialog, says why, and Try again deletes", async () => {
    const calls = serve(
      [record("a")],
      [503, { error: "This check couldn't be deleted. Please try again." }],
      [204],
    );
    mount(<HistoryScreen checksOn />);
    await flush();
    await open("a");
    act(() => buttonByText(dialog()!, "Delete")!.click());
    await flush();
    const d = dialog()!;
    expect(d.querySelector('[role="alert"]')?.textContent).toBe(
      "Spector couldn't delete this check right now. Please try again.",
    );
    expect(rows()).toHaveLength(1);
    act(() => buttonByText(d, "Try again")!.click());
    await flush();
    await flush();
    expect(calls).toEqual(["DELETE /api/checks/a", "DELETE /api/checks/a"]);
    expect(document.body.textContent).toContain("Checks you run appear here.");
  });

  it("on 409 says to stop it first and offers no Delete", async () => {
    serve([record("a", { state: "stopped" })], [409, { error: "still running" }]);
    mount(<HistoryScreen checksOn />);
    await flush();
    await open("a");
    act(() => buttonByText(dialog()!, "Delete")!.click());
    await flush();
    const d = dialog()!;
    expect(d.querySelector('[role="alert"]')?.textContent).toBe(
      "This check is still running. Stop it first.",
    );
    expect(buttonByText(d, "Delete")).toBeUndefined();
    expect(buttonByText(d, "Try again")).toBeUndefined();
    expect(buttonByText(d, "Cancel")).toBeDefined();
    expect(rows()).toHaveLength(1);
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
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: "History couldn't be read." }), { status: 503 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    mount(<HistoryScreen checksOn />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(document.body.textContent).toContain("Couldn't load your checks.");
    expect(document.body.textContent).not.toContain("Checks you run appear here.");
    const again = [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Try again",
    )!;
    fetchMock.mockImplementation(
      async () => new Response(JSON.stringify({ checks: [record("back")] }), { status: 200 }),
    );
    await act(async () => {
      again.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(rows()[0]!.textContent).toContain("back.pdf");
  });

  it("treats a network failure the same way", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("offline"))),
    );
    mount(<HistoryScreen checksOn />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(document.body.textContent).toContain("Couldn't load your checks.");
  });
});

describe("History in the nav", () => {
  it("is listed right under New check only when checks are on and there is a store", () => {
    expect(navItems({ checksOn: false, history: true }).some((i) => i.label === "History")).toBe(
      false,
    );
    expect(navItems({ checksOn: true, history: false }).some((i) => i.label === "History")).toBe(
      false,
    );
    const items = navItems({ checksOn: true, history: true });
    expect(items[0]).toMatchObject({
      href: "/checks",
      label: "History",
      place: "main",
      group: "main",
      built: true,
    });
  });
});

describe("History rows and matters (F6 screens)", () => {
  it("shows Filed to <matter> under the counts line; nothing for an unfiled check", () => {
    mount(
      <HistoryList
        checksOn
        checks={[
          record("filed", { matter: { id: "m1", name: "Bellhaven contract dispute" } }),
          record("loose", { startedAt: "2026-12-05T09:00:00.000Z", matter: null }),
        ]}
      />,
    );
    const [filed, loose] = rows();
    const lines = [...filed!.querySelector("a")!.children].map((c) => c.textContent);
    expect(lines.at(-1)).toBe("Filed to Bellhaven contract dispute");
    expect(lines.at(-2)).toContain("2 citations: 2 verified");
    expect(loose!.textContent).not.toContain("Filed to");
  });

  it("offers Delete only on the viewer's own checks", () => {
    mount(
      <HistoryList
        checksOn
        onDeleted={() => {}}
        checks={[
          record("mine", { mine: true }),
          record("theirs", { mine: false, startedAt: "2026-12-05T09:00:00.000Z" }),
        ]}
      />,
    );
    const [mine, theirs] = rows();
    expect(mine!.querySelector('button[aria-label="Delete mine.pdf"]')).not.toBeNull();
    expect(theirs!.querySelector("button")).toBeNull();
  });

  it("offers no Delete when the server didn't say the check is the viewer's (fails closed, as the check page does)", () => {
    mount(<HistoryList checksOn onDeleted={() => {}} checks={[record("unsaid")]} />);
    expect(rows()[0]!.querySelector("button")).toBeNull();
  });

  it("CheckRows lists a matter's checks with the same row, without repeating the matter", async () => {
    const { CheckRows } = await import("./history-list");
    mount(
      <CheckRows
        checks={[
          record("filed", {
            matter: { id: "m1", name: "Bellhaven contract dispute" },
            mine: false,
          }),
        ]}
        showMatter={false}
      />,
    );
    const row = rows()[0]!;
    expect(row.querySelector("a")!.getAttribute("href")).toBe("/checks/filed");
    expect(row.textContent).toContain("2 citations: 2 verified");
    expect(row.textContent).not.toContain("Filed to");
    expect(row.querySelector("button")).toBeNull();
  });
});
