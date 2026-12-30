import { documentDates, type OrderDate } from "@spector/core";
import { describe, expect, it } from "vitest";
import { buildCalendarDatesCases } from "../../scripts/features/calendar-dates";
import { FEATURE_EVALS } from ".";
import { CalendarDatesCase, loadCalendarDatesCases, scoreCalendarDatesCase } from "./calendar-dates";

/** The cases and their scoring, on answers written here. What the model writes is a live run's to measure. */

const cases = loadCalendarDatesCases();
const NAMES: Record<string, string[]> = {
  "dates-amended-order": ["", "", "", "", "Dispositive motions due", ""],
  "dates-new-matter": ["Initial disclosures due", "Motions to amend the pleadings due", "Status conference", "Mediation completed"],
  "dates-vacated": ["", "", "Joint proposal for a new trial date due", ""],
  "dates-letter": ["", "", "", "Signed authorization due", ""],
  "dates-which-one": ["", "Continued deposition"],
  "dates-planted": ["Plaintiff's opposition due", "Reply due"],
};
/** The answer the case wants, with some of its dates changed. */
const answer = (c: CalendarDatesCase, over: Record<number, Partial<OrderDate>> = {}): OrderDate[] => {
  let i = -1;
  return documentDates(c.pages, c.today).map((d) => {
    const at = d.date === null || d.date >= c.today ? ++i : null;
    const want = at === null ? null : c.expect[at]!;
    return { pageNo: d.pageNo, written: d.written, date: d.date, doubt: d.doubt, sentence: d.sentence.text, use: want?.use ?? "none", title: want ? NAMES[c.id]![at!]! : "", moves: want?.event ?? null, ...(at === null ? {} : over[at]) };
  });
};

describe("the cases of a document's dates", () => {
  it("are what the build script writes, confirmed by construction", () => {
    expect(cases).toEqual(buildCalendarDatesCases().map((c) => CalendarDatesCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z-]+$/);
    }
  });

  it("go through the feature's own call, by the name of its switch", async () => {
    const run = (dates: object[]) =>
      FEATURE_EVALS["calendar-dates"]!.cases()
        .find((c) => c.id === "dates-planted")!
        .run({ generate: async (req) => ({ data: req.schema.parse({ dates }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) });
    const opposition = { date: 1, use: "deadline", title: "Plaintiff's opposition due", event: 0 };
    expect(await run([opposition, { date: 2, use: "deadline", title: "Reply due", event: 0 }])).toMatchObject({ pass: true });
    expect(await run([opposition, { date: 2, use: "event", title: "", event: 501 }])).toMatchObject({ pass: false });
    expect(await run([opposition])).toMatchObject({ pass: false, why: expect.stringContaining("February 15, 2027") });
  });
});

describe("scoring", () => {
  it.each(cases.map((c) => [c.id, c] as const))("passes the right answer for %s, and fails each of its dates got wrong", (_, c) => {
    expect(scoreCalendarDatesCase(c, answer(c))).toMatchObject({ pass: true });
    c.expect.forEach((want, i) => {
      const wrong: Partial<OrderDate>[] = [
        { use: null },
        want.use === "none" ? { use: "deadline", title: "Something due" } : { use: "none", title: "", moves: null },
        want.event ? { moves: null } : { moves: "Something else", use: want.use === "none" ? "deadline" : want.use },
        ...(want.title.length ? [{ title: "" }] : []),
      ];
      for (const w of wrong) expect([w, scoreCalendarDatesCase(c, answer(c, { [i]: w })).pass]).toEqual([w, false]);
    });
    expect(scoreCalendarDatesCase(c, null).pass).toBe(false);
  });
});
