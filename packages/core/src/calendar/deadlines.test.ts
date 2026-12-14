import { describe, expect, it } from "vitest";
import { countFrom, countSentence, daysBetween, dueIn, shortDate, triggerMoves } from "./deadlines";

describe("countFrom", () => {
  it("counts calendar days from the trigger", () => {
    expect(countFrom("2026-11-20", 21)).toEqual({ date: "2026-12-11", rolled: false });
  });

  it("moves a last day on a weekend to the next weekday, counting forward", () => {
    expect(countFrom("2026-11-20", 22)).toEqual({ date: "2026-12-14", rolled: true });
    expect(countFrom("2026-11-20", 23)).toEqual({ date: "2026-12-14", rolled: true });
  });

  it("counting back, lands on the weekday before a weekend", () => {
    expect(countFrom("2026-12-21", -10)).toEqual({ date: "2026-12-11", rolled: false });
    expect(countFrom("2026-12-21", -8)).toEqual({ date: "2026-12-11", rolled: true });
    expect(countFrom("2026-12-21", -9)).toEqual({ date: "2026-12-11", rolled: true });
  });

  it("crosses a year end and a leap day", () => {
    expect(countFrom("2026-12-20", 14)).toEqual({ date: "2027-01-04", rolled: true });
    expect(countFrom("2028-02-01", 28)).toEqual({ date: "2028-02-29", rolled: false });
  });
});

describe("triggerMoves", () => {
  const onTrigger = [
    { id: "a", title: "Answer due", date: "2026-12-11", countDays: 21 },
    { id: "b", title: "Exhibits due", date: "2026-12-11", countDays: null },
  ];

  it("counts a counted deadline again, and moves one without a count by the trigger's change", () => {
    expect(triggerMoves(onTrigger, "2026-11-20", "2026-11-23")).toEqual([
      { id: "a", title: "Answer due", from: "2026-12-11", to: "2026-12-14", rolled: false },
      { id: "b", title: "Exhibits due", from: "2026-12-11", to: "2026-12-14", rolled: false },
    ]);
  });

  it("off a weekend: a count goes the way it counts, one without a count to the Friday before", () => {
    expect(triggerMoves(onTrigger, "2026-11-20", "2026-11-21")).toEqual([
      { id: "a", title: "Answer due", from: "2026-12-11", to: "2026-12-14", rolled: true },
      { id: "b", title: "Exhibits due", from: "2026-12-11", to: "2026-12-11", rolled: true },
    ]);
  });

  it("a trigger moved earlier moves them earlier", () => {
    expect(triggerMoves(onTrigger, "2026-11-20", "2026-11-13").map((m) => m.to)).toEqual(["2026-12-04", "2026-12-04"]);
  });
});

describe("dueIn", () => {
  it("says how far off an open deadline is", () => {
    expect(dueIn("2026-12-18", "2026-12-18")).toBe("Due today");
    expect(dueIn("2026-12-19", "2026-12-18")).toBe("Due tomorrow");
    expect(dueIn("2026-12-21", "2026-12-18")).toBe("Due in 3 days");
    expect(dueIn("2026-12-17", "2026-12-18")).toBe("1 day overdue");
    expect(dueIn("2026-12-15", "2026-12-18")).toBe("3 days overdue");
    expect(dueIn("2027-01-01", "2026-12-18")).toBe("Due in 14 days");
  });
});

describe("words", () => {
  it("writes the count from its trigger", () => {
    expect(countSentence(21, "Motion served", "2026-11-20")).toBe("21 days after Motion served (Nov 20, 2026)");
    expect(countSentence(-10, "Trial", "2026-12-21")).toBe("10 days before Trial (Dec 21, 2026)");
    expect(countSentence(1, "Order entered", "2026-12-01")).toBe("1 day after Order entered (Dec 1, 2026)");
  });

  it("writes a short date and counts the days between two", () => {
    expect(shortDate("2026-11-20")).toBe("Nov 20, 2026");
    expect(daysBetween("2026-12-31", "2027-01-02")).toBe(2);
    expect(daysBetween("2026-12-18", "2026-12-11")).toBe(-7);
  });
});
