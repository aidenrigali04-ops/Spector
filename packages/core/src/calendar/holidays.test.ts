import { describe, expect, it } from "vitest";
import { isFederalHoliday } from "./holidays";

describe("isFederalHoliday", () => {
  it("knows the eleven of a year, on the weekdays they're observed", () => {
    const year = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10));
    const weekday = (day: string) => ![0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
    // The Office of Personnel Management's list for 2027. New Year's Day 2028 is a Saturday, so it's kept on December 31.
    expect(year.filter((d) => isFederalHoliday(d) && weekday(d))).toEqual([
      "2027-01-01",
      "2027-01-18",
      "2027-02-15",
      "2027-05-31",
      "2027-06-18",
      "2027-07-05",
      "2027-09-06",
      "2027-10-11",
      "2027-11-11",
      "2027-11-25",
      "2027-12-24",
      "2027-12-31",
    ]);
  });

  it("leaves ordinary days alone, and a last Monday of May that isn't the fourth", () => {
    for (const day of ["2026-12-24", "2026-12-28", "2027-05-24", "2027-11-18", "2027-01-11"]) expect(isFederalHoliday(day), day).toBe(false);
  });
});
