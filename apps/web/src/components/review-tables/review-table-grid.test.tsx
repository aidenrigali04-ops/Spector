// @vitest-environment jsdom
import { act, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewCell, ReviewTable, ReviewTableSummary } from "@/server/review-tables/queries";
import { ShellContext } from "../shell/shell-context";
import { TooltipProvider } from "../ui";

const { save, decide } = vi.hoisted(() => ({ save: vi.fn(), decide: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/(paper)/(app)/review-tables/actions", () => ({ saveReviewCell: save, decideReviewCell: decide }));

const { ReviewTableGrid } = await import("./review-table-grid");
const { ReviewTablesHome } = await import("./review-tables-home");

/* The table filled in by hand: what it counts, what a cell says of its review, and answering from a list. */

const AT = "2026-12-29T12:00:00.000Z";
const LEASE = "Can it be assigned?, Lease";
const doc = (n: number, name: string, excluded: ReviewTable["documents"][number]["excluded"] = null) => ({ id: `r${n}`, fileId: `f${n}`, name, removed: false, excluded });
const table = (over: Partial<ReviewTable> = {}): ReviewTable => ({
  id: "t1",
  name: "Diligence",
  matterId: "m1",
  matterLabel: "Ridgeway",
  matterDeleted: false,
  createdByName: "Dana Okafor",
  createdAt: AT,
  questions: [{ id: "q1", question: "Can it be assigned?", answerType: "yes_no", choices: null, version: 2, writtenByName: "Dana Okafor", writtenAt: AT, history: [] }],
  documents: [doc(1, "Lease")],
  cells: [],
  earlier: [],
  ...over,
});
const cell = (over: Partial<ReviewCell> = {}): ReviewCell => ({
  rowId: "r1",
  columnId: "q1",
  answer: "yes",
  answeredByName: "Dana Okafor",
  answeredAt: AT,
  source: null,
  review: null,
  began: null,
  seen: "x",
  ...over,
});
const review = { decision: "reviewed" as const, reason: null, byName: "Sam Reyes", at: AT, outdated: false };
const source = { pageNo: 3, start: 4, end: 12, quote: "may assign", linkedByName: "Sam Reyes", linkedAt: AT, revision: 1, stale: false, typed: false, printedPage: null };
const earlier = [{ rowId: "r1", columnId: "q1", answer: "yes", version: 1, answerType: "yes_no" as const, answeredByName: "Dana Okafor" }];

let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // The menu measures itself, which this browser can't do.
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "<div id=root></div>";
  root = createRoot(document.getElementById("root")!);
});
afterEach(() => act(() => root.unmount()));

const render = (node: React.ReactNode) =>
  act(async () =>
    root.render(
      <ShellContext.Provider value={{ notify: vi.fn() } as unknown as ContextType<typeof ShellContext>}>
        <TooltipProvider>{node}</TooltipProvider>
      </ShellContext.Provider>,
    ),
  );
const show = (over: Partial<ReviewTable> = {}) => render(<ReviewTableGrid table={table(over)} timeZone="America/New_York" />);
const text = () => document.body.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
const list = () => document.querySelector("select");
const open = () => act(async () => document.querySelector<HTMLButtonElement>('[data-cell="r1:q1"]')!.click());
const menu = async () => {
  await act(async () => button(`Actions for ${LEASE}`)!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  return [...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent);
};

describe("what a table counts as answered", () => {
  const excluded = { reason: "A duplicate", byName: "Sam Reyes", at: AT };

  it("leaves out the answers on an excluded document, and says one is excluded", async () => {
    await show({ documents: [doc(1, "Lease"), doc(2, "Copy", excluded)], cells: [cell(), cell({ rowId: "r2" })] });
    expect(text()).toContain("2 documents (1 excluded) · 1 question · 1 answered");
  });

  it("asks nothing of an excluded document in the list of tables either", async () => {
    const one: ReviewTableSummary = { id: "t1", name: "Diligence", matterId: "m1", matterLabel: "Ridgeway", createdByName: "Dana Okafor", createdAt: AT, documents: 3, excluded: 1, questions: 2, answered: 3 };
    await render(<ReviewTablesHome tables={[one]} matters={[]} timeZone="America/New_York" />);
    expect(text()).toContain("3 of 4");
  });
});

describe("a cell's review", () => {
  it("says who reviewed it and when, without pointing at anything", async () => {
    await show({ cells: [cell({ review })] });
    expect(text()).toContain("Reviewed by Sam Reyes, Dec 29, 2026, 7:00 AM");
  });

  it("gives the reason it was sent back for", async () => {
    await show({ cells: [cell({ review: { ...review, decision: "needs_review", reason: "Check the rider" } })] });
    expect(text()).toContain("Marked by Sam Reyes, Dec 29, 2026, 7:00 AM · Check the rider");
  });

  it("offers a changed source to link again, and no review that would change nothing", async () => {
    await show({ cells: [cell({ review, source: { ...source, stale: true } })] });
    expect(await menu()).toEqual(["Link the source again…Its text changed. Mark this reviewed after that.", "Unlink source", "Mark needs review"]);
  });

  it("offers a review of an answer whose source still reads as linked", async () => {
    await show({ cells: [cell({ source })] });
    expect(await menu()).toEqual(["Change source…", "Unlink source", "Mark reviewed", "Mark needs review"]);
  });
});

describe("a list that opens on the earlier version's answer", () => {
  it("saves it when the person confirms it", async () => {
    save.mockResolvedValueOnce({ ok: true, cell: cell() });
    await show({ earlier });
    await open();
    expect(list()!.value).toBe("yes");
    await act(async () => button("Answer Yes")!.click());
    expect(save).toHaveBeenCalledWith("r1", "q1", "yes");
    expect(text()).toContain("1 answered");
  });

  it("saves nothing when it's left as it was", async () => {
    await show({ earlier });
    await open();
    await act(async () => list()!.blur());
    expect(list()).toBeNull();
    expect(save).not.toHaveBeenCalled();
    expect(text()).toContain("0 answered");
  });

  it("stays open on the way to the button, and closes when that is left", async () => {
    await show({ earlier });
    await open();
    await act(async () => button("Answer Yes")!.focus());
    expect(list()).not.toBeNull();
    await act(async () => button("Answer Yes")!.blur());
    expect(list()).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it("saves another option as soon as it's picked", async () => {
    save.mockResolvedValueOnce({ ok: true, cell: cell({ answer: "no" }) });
    await show({ earlier });
    await open();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(list(), "no");
      list()!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(save).toHaveBeenCalledWith("r1", "q1", "no");
  });

  it("has nothing to confirm where there was no earlier answer", async () => {
    await show();
    await open();
    expect(list()!.value).toBe("");
    expect([...document.querySelectorAll("td button")]).toEqual([]);
  });
});
