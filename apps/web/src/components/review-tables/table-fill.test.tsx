// @vitest-environment jsdom
import { act, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewCell, ReviewTable } from "@/server/review-tables/queries";
import type { ReviewSuggestion } from "@/server/review-tables/suggestions";
import { ShellContext } from "../shell/shell-context";
import { TooltipProvider } from "../ui";

const { refresh, accept, dismiss, save } = vi.hoisted(() => ({ refresh: vi.fn(), accept: vi.fn(), dismiss: vi.fn(), save: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/app/(paper)/(app)/review-tables/actions", () => ({ acceptReviewSuggestion: accept, dismissReviewSuggestion: dismiss, saveReviewCell: save }));

const { ReviewTableGrid } = await import("./review-table-grid");

/*
 * What Spector suggests in a review table's cells, and what a person does with it. The server is stood in for here: what
 * it does is in server/review-tables/fill-route.test.ts.
 */

const AT = "2026-12-29T12:00:00.000Z";
const table = (over: Partial<ReviewTable> = {}): ReviewTable => ({
  id: "t1",
  name: "Diligence",
  matterId: "m1",
  matterLabel: "Ridgeway",
  matterDeleted: false,
  createdByName: "Dana Okafor",
  createdAt: AT,
  questions: [{ id: "q1", question: "Whose law governs?", answerType: "text", choices: null, version: 1, writtenByName: "Dana Okafor", writtenAt: AT, history: [] }],
  documents: ["Lease", "Letter"].map((name, i) => ({ id: `r${i + 1}`, fileId: `f${i + 1}`, name, removed: false, excluded: null })),
  cells: [],
  earlier: [],
  ...over,
});
const suggestion = (over: Partial<ReviewSuggestion> = {}): ReviewSuggestion => ({
  id: "s1",
  rowId: "r1",
  columnId: "q1",
  status: "suggested",
  answer: "Delaware",
  source: { pageNo: 3, start: 4, end: 24, quote: "the laws of Delaware", revision: 1, typed: false, printedPage: null },
  otherPages: [],
  pagesRead: [1, 2, 3],
  pagesPoor: [],
  pagesTotal: 3,
  askedByName: "Sam Reyes",
  askedAt: AT,
  reading: false,
  outdated: false,
  ...over,
});
const cell = (over: Partial<ReviewCell> = {}): ReviewCell => ({
  rowId: "r1",
  columnId: "q1",
  answer: "Delaware",
  answeredByName: "Dana Okafor",
  answeredAt: AT,
  source: null,
  review: null,
  began: { answer: "Delaware", byName: "Dana Okafor", at: AT },
  seen: "x",
  ...over,
});

const notify = vi.fn();
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const comes = (body: object, status = 200) => fetched.mockResolvedValueOnce(Response.json(body, { status }));
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  vi.clearAllMocks();
  fetched.mockReset();
  vi.stubGlobal("fetch", fetched);
  document.body.innerHTML = "<div id=root></div>";
  root = createRoot(document.getElementById("root")!);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

const show = (suggestions: ReviewSuggestion[] | null, over: Partial<ReviewTable> = {}, viewOnly = false) =>
  act(async () =>
    root.render(
      <ShellContext.Provider value={{ notify } as unknown as ContextType<typeof ShellContext>}>
        <TooltipProvider>
          <ReviewTableGrid table={table(over)} timeZone="America/New_York" suggestions={suggestions} viewOnly={viewOnly} />
        </TooltipProvider>
      </ShellContext.Provider>,
    ),
  );
const text = () => document.body.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
const press = (name: string) =>
  act(async () => {
    const b = button(name);
    if (!b) throw new Error(`no button "${name}" in ${text()}`);
    b.click();
  });
const LEASE = "Whose law governs?, Lease";
const LETTER = "Whose law governs?, Letter";

describe("a suggestion in a cell", () => {
  it("shows its passage and page, and isn't counted as an answer", async () => {
    await show([suggestion({ otherPages: [5] })]);
    expect(text()).toContain("0 answered · 1 suggestion to check");
    expect(document.querySelector(`[aria-label="Spector suggests: ${LEASE}"]`)!.textContent).toMatch(/Delaware.*the laws of Delaware.*Source p\. 3.*Page 5 may answer it differently\./);
    expect(document.querySelector('a[href*="records/f1"][href*="p=3"]')!.getAttribute("href")).toBe("/matters/m1/records/f1?p=3&s=4-24&r=1#passage");
    expect(button(`Ask Spector: ${LETTER}`)).toBeTruthy();
  });

  it("says when a person typed in the page it's from", async () => {
    await show([suggestion({ source: { ...suggestion().source!, typed: true } })]);
    expect(text()).toContain("Source p. 3, typed by a person");
    expect(text()).not.toContain("read well");
  });

  it("gives the number printed on its page beside the page's own", async () => {
    await show([suggestion({ source: { ...suggestion().source!, typed: true, printedPage: "SMITH 000123" } })]);
    expect(text()).toContain("Source p. 3 (printed SMITH 000123), typed by a person");
  });

  it("becomes the person's answer when it's accepted, and says where it began", async () => {
    await show([suggestion()]);
    accept.mockResolvedValueOnce({ ok: true, taken: false, cell: cell() });
    await press(`Accept: ${LEASE}`);
    expect(accept).toHaveBeenCalledWith("s1");
    expect(text()).toContain("1 answered");
    expect(text()).not.toContain("to check");
    expect(text()).toContain("Answered by Dana Okafor");
    expect(text()).toContain("Started as Spector's suggestion");
    expect(notify).not.toHaveBeenCalled();
  });

  it("opens in the editor to be changed, and saves as a changed suggestion", async () => {
    await show([suggestion()]);
    await press(`Change: ${LEASE}`);
    const box = document.querySelector("textarea")!;
    expect(box.value).toBe("Delaware");
    // Left without a change, it's nobody's answer.
    await act(async () => box.blur());
    expect(accept).not.toHaveBeenCalled();
    await press(`Change: ${LEASE}`);
    const again = document.querySelector("textarea")!;
    accept.mockResolvedValueOnce({ ok: true, taken: false, cell: cell({ answer: "State of Delaware" }) });
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(again, "State of Delaware");
      again.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => void again.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(accept).toHaveBeenCalledWith("s1", "State of Delaware");
    expect(save).not.toHaveBeenCalled();
    expect(text()).toContain("Started as Spector's suggestion: Delaware");
  });

  it("gives way to an answer somebody gave first, and says whose", async () => {
    await show([suggestion()]);
    accept.mockResolvedValueOnce({ ok: true, taken: true, cell: cell({ answer: "Ohio", answeredByName: "Sam Reyes", began: null }) });
    await press(`Accept: ${LEASE}`);
    expect(notify).toHaveBeenCalledWith("Sam Reyes answered this first, so their answer stays.");
    expect(text()).toContain("Ohio");
    expect(text()).not.toContain("Started as");
  });

  it("stays when it can't be accepted, with why", async () => {
    await show([suggestion({ outdated: true })]);
    accept.mockResolvedValueOnce({ ok: false, message: "The page no longer has this passage. Ask Spector again." });
    await press(`Accept: ${LEASE}`);
    expect(document.querySelector('[role="alert"]')!.textContent).toContain("no longer has this passage");
    comes({ status: "read", suggestions: [suggestion({ id: "s2", status: "not_found", answer: null, source: null })], unchecked: [] });
    await press(`Ask Spector again: ${LEASE}`);
    expect(JSON.parse(fetched.mock.calls[0]![1].body as string)).toEqual({ row: "r1", columns: ["q1"], again: true });
    expect(text()).toContain("Not found in the pages Spector read: 1 to 3 of 3.");
  });

  it("leaves the keyboard on its cell, even when the next frame comes before the cell is drawn", async () => {
    // A busy page: the frame that was asked for comes at once.
    const frame = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((then) => (then(0), 0));
    try {
      await show([suggestion(), suggestion({ id: "s2", rowId: "r2" })]);
      accept.mockResolvedValueOnce({ ok: true, taken: false, cell: cell() });
      await press(`Accept: ${LEASE}`);
      expect(document.activeElement?.getAttribute("data-cell")).toBe("r1:q1");
      expect(document.activeElement?.textContent).toContain("Answered by Dana Okafor");
      dismiss.mockResolvedValue({ ok: true });
      await press(`Dismiss: ${LETTER}`);
      expect(document.activeElement?.textContent).toContain("Add answer");
      await press(`Undo dismissing the suggestion: ${LETTER}`);
      expect(document.activeElement?.getAttribute("aria-label")).toBe(`Change: ${LETTER}`);
    } finally {
      frame.mockRestore();
    }
  });

  it("is dismissed, and brought back", async () => {
    await show([suggestion()]);
    dismiss.mockResolvedValue({ ok: true });
    await press(`Dismiss: ${LEASE}`);
    expect(text()).toContain("Suggestion dismissed.");
    expect(text()).not.toContain("to check");
    await press(`Undo dismissing the suggestion: ${LEASE}`);
    expect(dismiss.mock.calls).toEqual([["s1"], ["s1", true]]);
    expect(text()).toContain("1 suggestion to check");
  });

  it("can be asked for again where an accepted answer was cleared", async () => {
    await show([suggestion({ status: "cleared" })]);
    expect(text()).toContain("0 answered");
    comes({ status: "read", suggestions: [suggestion({ id: "s2" })], unchecked: [] });
    await press(`Ask Spector again: ${LEASE}`);
    expect(text()).toContain("1 suggestion to check");
  });

  it("says in the cell when a document has nothing to read", async () => {
    await show([]);
    comes({ status: "no_text" });
    await press(`Ask Spector: ${LETTER}`);
    expect(text()).toContain("This document has no text to read.");
    expect(button(`Ask Spector again: ${LETTER}`)).toBeTruthy();
  });
});

it("reads five documents for a question at a press, says how many are left, and goes on when it's told to", async () => {
  fetched.mockImplementation(async (_url, init) => {
    const { row } = JSON.parse(init.body as string) as { row: string };
    return Response.json({ status: "read", suggestions: [suggestion({ id: `s-${row}`, rowId: row })], unchecked: [] });
  });
  await show([], { documents: Array.from({ length: 8 }, (_, i) => ({ id: `r${i + 1}`, fileId: `f${i + 1}`, name: `Letter ${i + 1}`, removed: false, excluded: null })) });
  const menu = button("Actions for the question: Whose law governs?")!;
  await act(async () => void menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((m) => m.textContent === "Fill with Spector")!.click());
  expect(fetched).toHaveBeenCalledTimes(5);
  expect(text()).toContain("Spector read 5 documents: 5 suggestions to check. 3 more to read.");
  await press("Read the other 3");
  expect(fetched).toHaveBeenCalledTimes(8);
  expect(text()).toContain("0 answered · 8 suggestions to check");
  expect(text()).not.toContain("more to read");
});

describe("a press over more than one cell", () => {
  const TWO = table().questions.concat({ ...table().questions[0]!, id: "q2", question: "How long is the notice?" });
  const bodies = () => fetched.mock.calls.map(([, init]) => JSON.parse(init.body as string) as { row: string; columns: string[]; again?: boolean });
  const found = (row: string, columns: string[]) => ({ status: "read", suggestions: columns.map((c) => suggestion({ id: `${row}${c}`, rowId: row, columnId: c })), unchecked: [], unread: [] });

  it("asks each document once for every empty cell, and leaves what's answered, waiting or dismissed", async () => {
    fetched.mockImplementation(async (_url, init) => {
      const { row, columns } = JSON.parse(init.body as string) as { row: string; columns: string[] };
      return Response.json(found(row, columns));
    });
    await show([suggestion({ status: "dismissed", rowId: "r2" })], { questions: TWO, cells: [cell({ rowId: "r1", columnId: "q1", began: null })] });
    await press("Fill empty cells");
    expect(bodies()).toEqual([{ row: "r1", columns: ["q2"] }, { row: "r2", columns: ["q2"] }]);
    expect(text()).toContain("Every empty cell");
    expect(text()).toContain("Spector read 2 documents: 2 suggestions to check. 1 cell was left as it is");
    // Nothing's left to ask for, so the button goes.
    expect(button("Fill empty cells")).toBeUndefined();
  });

  it("reads five documents of the table at a press, and says how many the next one reads", async () => {
    fetched.mockImplementation(async (_url, init) => {
      const { row, columns } = JSON.parse(init.body as string) as { row: string; columns: string[] };
      return Response.json(found(row, columns));
    });
    await show([], { questions: TWO, documents: Array.from({ length: 12 }, (_, i) => ({ id: `r${i + 1}`, fileId: `f${i + 1}`, name: `Letter ${i + 1}`, removed: false, excluded: null })) });
    await press("Fill empty cells");
    expect(fetched).toHaveBeenCalledTimes(5);
    expect(text()).toContain("Spector read 5 documents: 10 suggestions to check. 7 more to read.");
    await press("Read the next 5");
    await press("Read the other 2");
    expect(bodies().map((b) => b.row)).toEqual(Array.from({ length: 12 }, (_, i) => `r${i + 1}`));
    expect(text()).toContain("24 suggestions to check");
    expect(button("Fill empty cells")).toBeUndefined();
  });

  it("reads one document for all of its questions from its own menu, ten and then the rest", async () => {
    fetched.mockImplementation(async (_url, init) => {
      const { row, columns } = JSON.parse(init.body as string) as { row: string; columns: string[] };
      return Response.json(found(row, columns));
    });
    await show([], { questions: Array.from({ length: 12 }, (_, i) => ({ ...table().questions[0]!, id: `q${i + 1}`, question: `Question ${i + 1}?` })) });
    const menu = button("Actions for Lease")!;
    await act(async () => void menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((m) => m.textContent === "Fill with Spector")!.click());
    expect(bodies().map((b) => [b.row, b.columns.length])).toEqual([["r1", 10]]);
    expect(text()).toContain("Spector read 1 document: 10 suggestions to check. 2 cells are still to fill.");
    await press("Go on");
    expect(bodies().map((b) => [b.row, b.columns.length])).toEqual([["r1", 10], ["r1", 2]]);
    expect(text()).toContain("0 answered · 12 suggestions to check");
  });
});

it("isn't there when it's off, for somebody who can only look, or on a document left out", async () => {
  const none = () => {
    expect(text()).not.toMatch(/Spector|to check/);
    expect([...document.querySelectorAll("button")].filter((b) => b.getAttribute("aria-label")?.includes("Spector"))).toEqual([]);
  };
  await show(null);
  none();
  await show([suggestion()], {}, true);
  none();
  await show([suggestion()], { documents: [{ ...table().documents[0]!, excluded: { reason: "Twice", byName: "Dana Okafor", at: AT } }] });
  none();
});
