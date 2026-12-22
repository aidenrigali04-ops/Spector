import { describe, expect, it } from "vitest";
import { EXPENSE_TYPES, expenseTypeLabel, formatElapsed, parseDuration, parseQuickEntry, timerMinutes } from "./time";

const MATTERS = [
  { id: "a", number: "2026-0001", name: "Bellhaven contract dispute", clientName: "Bellhaven Marine Supply Inc." },
  { id: "b", number: "2026-0002", name: "Bellhaven lease renewal", clientName: "Bellhaven Marine Supply Inc." },
  { id: "c", number: "2026-0003", name: "Ridgeway acquisition review", clientName: "Ridgeway Holdings LLC" },
  { id: "d", number: "2026-0014", name: "Smith v. Jones", clientName: "Smith Dental Group" },
];

describe("durations", () => {
  it.each([
    ["1.5", 90],
    ["1.5h", 90],
    [".25", 15],
    ["0.1", 6],
    ["2", 120],
    ["1h30m", 90],
    ["1h", 60],
    ["45m", 45],
    ["90min", 90],
    ["1:30", 90],
    ["0:06", 6],
  ])("%s is %i minutes", (text, minutes) => {
    expect(parseDuration(text)).toBe(minutes);
  });

  it.each(["", "abc", "1.5.5", "-1", "0", "25", "1:75", "100000m"])("%s isn't a duration", (text) => {
    expect(parseDuration(text)).toBeNull();
  });
});

describe("quick entry", () => {
  it("reads the time, then the matter, then the narrative", () => {
    expect(parseQuickEntry("1.5 smith v jones draft reply to motion", MATTERS)).toEqual({
      minutes: 90,
      matterId: "d",
      candidates: ["d"],
      narrative: "draft reply to motion",
    });
  });

  it("matches a matter by a word of its name, its number or its client", () => {
    expect(parseQuickEntry("0.3 contract call with Morgan", MATTERS)).toMatchObject({ minutes: 18, matterId: "a", narrative: "call with Morgan" });
    expect(parseQuickEntry("1h 2026-0003 data room review", MATTERS)).toMatchObject({ minutes: 60, matterId: "c", narrative: "data room review" });
    expect(parseQuickEntry("45m ridgeway diligence memo", MATTERS)).toMatchObject({ matterId: "c", narrative: "diligence memo" });
  });

  it("prefers the longest phrase that names one matter", () => {
    expect(parseQuickEntry("2 bellhaven lease draft amendment", MATTERS)).toMatchObject({ matterId: "b", narrative: "draft amendment" });
  });

  it("leaves the matter open when the words name more than one", () => {
    expect(parseQuickEntry("1 bellhaven call", MATTERS)).toEqual({ minutes: 60, matterId: null, candidates: ["a", "b"], narrative: "bellhaven call" });
  });

  it("is accent- and case-blind", () => {
    expect(parseQuickEntry("1 RÍDGEWAY call", MATTERS)).toMatchObject({ matterId: "c", narrative: "call" });
  });

  it("without a time or a matter, keeps the words as the narrative", () => {
    expect(parseQuickEntry("reviewed the file", MATTERS)).toEqual({ minutes: null, matterId: null, candidates: [], narrative: "reviewed the file" });
    expect(parseQuickEntry("1.5 reviewed the file", MATTERS)).toEqual({ minutes: 90, matterId: null, candidates: [], narrative: "reviewed the file" });
    expect(parseQuickEntry("   ", MATTERS)).toEqual({ minutes: null, matterId: null, candidates: [], narrative: "" });
  });
});

describe("the timer", () => {
  it("shows minutes and seconds, then hours", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(65)).toBe("1:05");
    expect(formatElapsed(3600 + 5 * 60 + 9)).toBe("1:05:09");
  });

  it("bills at least a minute, rounding seconds up", () => {
    expect(timerMinutes(0)).toBe(1);
    expect(timerMinutes(59)).toBe(1);
    expect(timerMinutes(61)).toBe(2);
    expect(timerMinutes(3600)).toBe(60);
  });
});

describe("expense types", () => {
  it("has labels for every type and Other last", () => {
    expect(EXPENSE_TYPES.at(-1)).toBe("other");
    expect(expenseTypeLabel("filing_fee")).toBe("Filing fee");
    expect(expenseTypeLabel("nonsense")).toBe("Other");
  });
});
