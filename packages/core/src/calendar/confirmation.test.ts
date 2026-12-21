import { describe, expect, it } from "vitest";
import { changedInputs, countingAssumptions, type DeadlineInputs, REVIEW_LABEL, reviewSentence } from "./confirmation";

const answer: DeadlineInputs = {
  triggerEvent: "Complaint served",
  triggerDate: "2026-11-27",
  triggerSource: "Proof of service, Dkt. 4",
  jurisdiction: "S.D.N.Y.",
  rule: "Fed. R. Civ. P. 12(a)(1)(A)(i)",
  countDays: 21,
  due: "2026-12-18",
};

describe("countingAssumptions", () => {
  it("says calendar days, which way a weekend moves, and that holidays aren't counted in", () => {
    expect(countingAssumptions(21)).toEqual([
      "Calendar days.",
      "A last day on a weekend moves to the next weekday.",
      "Court holidays aren't counted in: check them.",
    ]);
    expect(countingAssumptions(-7)[1]).toBe("A last day on a weekend moves to the weekday before.");
    expect(countingAssumptions(null)).toEqual(["The date was typed, not counted: check it against the rule."]);
  });
});

describe("changedInputs", () => {
  it("names what changed, and the date alone when nothing else did", () => {
    expect(changedInputs(answer, { ...answer, triggerDate: "2026-11-30", due: "2026-12-21" })).toEqual(["trigger moved"]);
    expect(changedInputs(answer, { ...answer, countDays: 24, rule: "Fed. R. Civ. P. 6(d)", due: "2026-12-21" })).toEqual(["count changed", "rule changed"]);
    expect(changedInputs({ ...answer, countDays: null }, { ...answer, countDays: null, due: "2026-12-21" })).toEqual(["date moved"]);
    expect(changedInputs(answer, answer)).toEqual([]);
  });
});

describe("reviewSentence", () => {
  const base = { inputs: answer, confirmed: null, disagreed: null, confirmers: 3 };
  it("says who confirmed it, who disagreed, or that it waits for a second attorney", () => {
    expect(reviewSentence({ ...base, state: "pending" })).toBe("Not yet confirmed by a second attorney.");
    expect(reviewSentence({ ...base, state: "confirmed", confirmed: { date: "2026-12-18", by: "Dev Patel", inputs: answer } })).toBe("Confirmed by Dev Patel.");
    expect(reviewSentence({ ...base, state: "disagree", disagreed: { date: "2026-12-21", by: "Rachel Lee" } })).toBe("Dates disagree: Rachel Lee counted Dec 21, 2026.");
  });

  it("shows both dates once the inputs change, and why", () => {
    expect(
      reviewSentence({
        ...base,
        state: "pending",
        inputs: { ...answer, triggerDate: "2026-11-30", due: "2026-12-21" },
        confirmed: { date: "2026-12-18", by: "Dev Patel", inputs: answer },
      }),
    ).toBe("Confirmed Dec 18, 2026 by Dev Patel. Now Dec 21, 2026 (trigger moved): not yet confirmed.");
  });

  it("says why it stays pending when no one may confirm it", () => {
    expect(reviewSentence({ ...base, state: "pending", confirmers: 0 })).toBe(
      "Not yet confirmed by a second attorney. No one else here may confirm it: it needs an attorney who didn't prepare it.",
    );
    expect(REVIEW_LABEL.pending).toBe("Pending verification");
  });
});
