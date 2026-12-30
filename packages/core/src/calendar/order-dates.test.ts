import { describe, expect, it } from "vitest";
import { sortDates, type OrderDate } from "./order-dates";

const TODAY = "2026-12-29";
const MOVABLE = [
  { id: "experts", day: "2027-02-01" },
  { id: "hearing", day: "2027-03-04" },
];
const day = (date: string | null, over: Partial<OrderDate> = {}): OrderDate => ({ pageNo: 1, written: date ?? "March 2027", date, doubt: null, sentence: "Expert disclosures are due then.", use: "deadline", title: "Expert disclosures due", moves: null, ...over });
const sorted = (...dates: OrderDate[]) => sortDates(dates, MOVABLE, TODAY).map(({ at, part, there, sure }) => ({ at, part, ...(there ? { there } : {}), ...(sure ? { sure } : {}) }));

describe("sortDates", () => {
  it("puts each date where it goes", () => {
    expect(sorted(day("2027-04-05", { moves: "experts" }), day("2027-05-03"), day("2027-06-07", { use: "event", title: "Pretrial conference" }), day("2026-12-01", { use: "none", title: "" }), day("2027-05-04", { use: null, title: "" }))).toEqual([
      { at: 0, part: "moves", sure: true },
      { at: 1, part: "adds", sure: true },
      { at: 2, part: "events" },
      { at: 3, part: "rest" },
      { at: 4, part: "rest" },
    ]);
  });

  it("is sure of no date that a person has to settle", () => {
    expect(
      sorted(
        day("2027-04-05", { doubt: "no_year" }),
        day(null, { doubt: "no_day" }),
        day("2027-04-06", { doubt: "other_weekday" }),
        day("2026-12-28"),
        day("2027-04-07", { title: "" }),
      ).some((d) => d.sure),
    ).toBe(false);
  });

  it("is sure of neither of two days for one event, and takes a day said twice once", () => {
    expect(sorted(day("2027-04-05", { moves: "experts" }), day("2027-04-06", { moves: "experts" })).some((d) => d.sure)).toBe(false);
    expect(sorted(day("2027-04-05", { moves: "experts" }), day("2027-04-05", { moves: "experts" })).map((d) => d.sure ?? false)).toEqual([true, false]);
    expect(sorted(day("2027-04-05"), day("2027-04-05")).map((d) => d.sure ?? false)).toEqual([true, false]);
  });

  it("says when a date is on the calendar already", () => {
    expect(sorted(day("2027-03-04", { use: "event", moves: "hearing" }))).toEqual([{ at: 0, part: "moves", there: true }]);
  });

  it("moves nothing that isn't there to be moved, or for a date that sets nothing", () => {
    expect(sorted(day("2027-04-05", { moves: "gone" }), day("2027-04-05", { use: "none", moves: "experts" }))).toEqual([
      { at: 0, part: "adds", sure: true },
      { at: 1, part: "rest" },
    ]);
  });
});
