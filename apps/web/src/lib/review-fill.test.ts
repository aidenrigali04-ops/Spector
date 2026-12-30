import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReviewSuggestion } from "@/server/review-tables/suggestions";
import { newPress, notFoundSaid, openCells, pressFill, pressOf, pressSaid, restSaid, STOPPED, suggestionNotes, type FillPress } from "./review-fill";

/* Fill with Spector in a review table: going through a column's documents, and what the screen says of it. */

const suggestion = (over: Partial<ReviewSuggestion>): ReviewSuggestion => ({
  id: "s1",
  rowId: "r1",
  columnId: "q1",
  status: "suggested",
  answer: "Delaware",
  source: { pageNo: 3, start: 0, end: 8, quote: "the laws of Delaware", revision: 1, typed: false, printedPage: null },
  otherPages: [],
  pagesRead: [1, 2, 3],
  pagesPoor: [],
  pagesTotal: 3,
  askedByName: "Dana Okafor",
  askedAt: "2026-12-29T12:00:00.000Z",
  reading: false,
  outdated: false,
  ...over,
});
const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ row: `r${i + 1}`, columns: ["q1"] }));
const reply = (body: object, status = 200) => Response.json(body, { status });
const read = (row: string, over: Partial<ReviewSuggestion> = {}) => reply({ status: "read", suggestions: [suggestion({ rowId: row, ...over })], unchecked: [] });

/** Presses, with `answer` for each document in turn; gives the documents told of and the end. */
async function press(n: number, answer: (row: string, signal: AbortSignal) => Response | Promise<Response>, controller = new AbortController(), onPress: (p: FillPress) => void = () => {}) {
  const asked: string[] = [];
  let [now, most] = [0, 0];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { row } = JSON.parse(init.body as string) as { row: string };
    asked.push(row);
    most = Math.max(most, ++now);
    try {
      await Promise.resolve();
      return await answer(row, init.signal!);
    } finally {
      now--;
    }
  });
  const told: [string, string[]][] = [];
  const end = await pressFill("t1", rows(n), { signal: controller.signal, onDocument: (ask, s, left) => told.push([ask.row, [...s.map((x) => x.status), ...left.values()]]), onPress });
  return { asked, told, end, most };
}
afterEach(() => vi.unstubAllGlobals());

describe("a press on a question", () => {
  it("reads every document, two at a time, and tells of each as it's done", async () => {
    const heard: number[] = [];
    const { asked, told, end, most } = await press(5, (row) => read(row, row === "r4" ? { status: "not_found" } : {}), undefined, (p) => heard.push(p.done));
    expect([asked.length, told.length, most]).toEqual([5, 5, 2]);
    expect(heard).toEqual([1, 2, 3, 4, 5]);
    expect(pressSaid(end)).toEqual(["Spector read 5 documents: 4 suggestions to check, 1 not found."]);
  });

  it("keeps what's done when a limit is reached, and says how many weren't read", async () => {
    let n = 0;
    const { told, end } = await press(6, (row) => (++n > 3 ? reply({ error: "You've reached today's limit for Spector. Try again tomorrow." }, 429) : read(row)));
    expect(told).toHaveLength(3);
    expect(pressSaid(end)).toEqual(["Spector read 3 documents: 3 suggestions to check.", "You've reached today's limit for Spector. Try again tomorrow. 3 documents weren't read."]);
  });

  it("keeps what's done when it's stopped", async () => {
    const controller = new AbortController();
    const { asked, told, end } = await press(
      4,
      (row, signal) =>
        row === "r1"
          ? read(row)
          : new Promise((_, no) => {
              signal.addEventListener("abort", () => no(new DOMException("", "AbortError")));
              if (row === "r3") controller.abort();
            }),
      controller,
    );
    expect([asked, told.map(([row]) => row), end.ended]).toEqual([["r1", "r2", "r3"], ["r1"], STOPPED]);
    expect(pressSaid(end)).toEqual(["Spector read 1 document: 1 suggestion to check.", "Stopped. 3 documents weren't read."]);
  });

  it("goes on past one that fails, and gives up after three", async () => {
    const one = await press(3, (row) => (row === "r2" ? reply({ error: "Try again." }, 502) : read(row)));
    expect(one.told).toContainEqual(["r2", ["failed"]]);
    expect(pressSaid(one.end)).toEqual(["Spector read 2 documents: 2 suggestions to check.", "1 document couldn't be read."]);
    const all = await press(20, () => reply({ error: "Spector had a problem." }, 502));
    expect(all.asked.length).toBeLessThanOrEqual(4);
    expect(all.end.ended).toBe("Spector had a problem.");
  });

  it("says what came of a document that gave nothing, in its cell and of the press", async () => {
    const bodies = [{ status: "no_text" }, { status: "refused" }, { status: "not_ready" }, { status: "read", suggestions: [], unchecked: ["q1"] }];
    const { told, end } = await press(4, (row) => reply(bodies[Number(row.slice(1)) - 1]!));
    expect(Object.fromEntries(told)).toEqual({ r1: ["no_text"], r2: ["refused"], r3: ["not_ready"], r4: ["unchecked"] });
    expect(pressSaid(end)).toEqual([
      "Spector read 1 document.",
      "1 answer couldn't be checked against its page, so it was left out.",
      "1 document hasn't been read into Records to the end.",
      "1 document has no text to read.",
      "1 document couldn't be read.",
    ]);
  });

  it("doesn't call a cell answered that was cleared or dismissed, nor read what somebody else has it reading", async () => {
    const status = { r1: { status: "cleared" }, r2: { status: "dismissed" }, r3: { status: "asked", reading: true } } as const;
    const { end } = await press(4, (row) => (row === "r4" ? reply({ status: "read", suggestions: [], unchecked: [] }) : read(row, status[row as "r1"])));
    expect(pressSaid(end)).toEqual([
      "1 cell was answered meanwhile.",
      "1 document is being read for somebody else now.",
      "2 cells were left as they are, because a suggestion there was dismissed or its answer cleared. You can ask again from the cell.",
    ]);
    expect(pressSaid(newPress(0))).toEqual([]);
  });

  it("asks only where nobody has answered or decided, and again where the page has changed", () => {
    const documents = ["empty", "answered", "waiting", "changed", "dismissed", "cleared", "missed", "reading", "given-up", "out", "gone"].map((id) => ({ id, removed: id === "gone", excluded: id === "out" ? {} : null }));
    const s: Record<string, ReviewSuggestion> = {
      waiting: suggestion({}),
      changed: suggestion({ outdated: true }),
      dismissed: suggestion({ status: "dismissed" }),
      cleared: suggestion({ status: "cleared" }),
      missed: suggestion({ status: "not_found" }),
      reading: suggestion({ status: "asked", reading: true }),
      "given-up": suggestion({ status: "asked" }),
    };
    expect(openCells(documents, [{ id: "q1" }], (row) => row === "answered", (row) => s[row] ?? null)).toEqual({
      asks: ["empty", "changed", "given-up"].map((row) => ({ row, columns: ["q1"] })),
      decided: 2,
    });
  });

  it("asks a document's questions together, ten at a time, and its others after the other documents", () => {
    const questions = Array.from({ length: 12 }, (_, i) => ({ id: `q${i + 1}` }));
    const documents = ["a", "b"].map((id) => ({ id, removed: false, excluded: null }));
    const { asks } = openCells(documents, questions, (row, column) => row === "b" && ["q1", "q2", "q3"].includes(column), () => null);
    expect(asks.map((x) => [x.row, x.columns.length, x.columns[0]])).toEqual([["a", 10, "q1"], ["b", 9, "q4"], ["a", 2, "q11"]]);
  });

  it("reads five documents a press and none of them twice, and says what's left as it is", () => {
    const some = (n: number, columns = ["q1"]) => Array.from({ length: n }, (_, i) => ({ row: `r${i + 1}`, columns }));
    const presses = (asks: ReturnType<typeof some>) => {
      const out: [number, ReturnType<typeof restSaid>][] = [];
      for (let left = asks; left.length; ) {
        const { now, rest } = pressOf(left);
        expect(new Set(now.map((a) => a.row)).size).toBe(now.length);
        out.push([now.length, restSaid(now, rest)]);
        left = rest;
      }
      return out;
    };
    expect(presses(some(12))).toEqual([[5, { said: "7 more to read.", go: "Read the next 5" }], [5, { said: "2 more to read.", go: "Read the other 2" }], [2, null]]);
    // More questions than a call takes: the same documents come round again, on a press of their own.
    expect(presses([...some(1), ...some(1, ["q11", "q12"])])).toEqual([[1, { said: "2 cells are still to fill.", go: "Go on" }], [1, null]]);
    expect(presses([...some(3), ...some(3, ["q11"])])).toEqual([[3, { said: "3 cells are still to fill.", go: "Go on" }], [3, null]]);
    expect(presses([...some(7), ...some(7, ["q11"])]).map(([n, more]) => [n, more?.go])).toEqual([[5, "Read the next 5"], [5, "Read the other 4"], [4, undefined]]);
  });
});

describe("what's said of a cell", () => {
  it("says which pages were read when nothing was found, and which couldn't be read well", () => {
    expect(notFoundSaid({ pagesRead: Array.from({ length: 40 }, (_, i) => i + 1), pagesPoor: [3, 7], pagesTotal: 52 })).toBe(
      "Not found in the pages Spector read: 1 to 40 of 52. Pages 3 and 7 couldn't be read well.",
    );
    expect(notFoundSaid({ pagesRead: [1], pagesPoor: [], pagesTotal: 1 })).toBe("Not found in the one page Spector read.");
  });

  it("says what to look at before a suggestion is accepted", () => {
    const LAW = { question: "Whose law governs?", answerType: "text" } as const;
    expect(suggestionNotes(LAW, suggestion({}))).toEqual([]);
    const source = suggestion({}).source!;
    expect(suggestionNotes({ ...LAW, answerType: "choice" }, suggestion({ answer: "Not allowed", otherPages: [5, 9], outdated: true, source }))).toEqual([
      "This page's text changed after Spector read it.",
      "The passage doesn't say this in these words. Check it before you accept.",
      "Pages 5 and 9 may answer it differently.",
    ]);
    expect(suggestionNotes(LAW, suggestion({ pagesPoor: [3], otherPages: [1, 3] }))).toEqual(["This page couldn't be read well.", "This page may also give another answer.", "Page 1 may answer it differently."]);
    // A number's cell has no unit, so what it's in is said while the passage is there.
    const notice = suggestion({ answer: "2", source: { ...source, quote: "on two months' written notice" } });
    expect(suggestionNotes({ question: "How long is the notice?", answerType: "number" }, notice)).toEqual(["The page gives this in months. A number answer doesn't keep the unit."]);
    expect(suggestionNotes({ question: "How many months of notice?", answerType: "number" }, notice)).toEqual([]);
    expect(suggestionNotes({ question: "What is the late fee?", answerType: "number" }, suggestion({ answer: "5", source: { ...source, quote: "a late fee of 5%" } }))).toEqual(["The page gives this as a percentage. A number answer doesn't keep the unit."]);
  });
});
