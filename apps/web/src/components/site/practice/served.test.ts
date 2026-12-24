import { describe, expect, it } from "vitest";
import { addDays, daysBetween } from "../../try/dates";
import { closed, count, everyDay, firstNinety } from "./served";

const days = (served: string) => Object.fromEntries(firstNinety(served).map((d) => [d.id, d.day]));

describe("the first 90 days of a federal case", () => {
  it("moves a last day off a holiday, and off a weekend that runs into one", () => {
    // Day 21 is Monday, July 5, 2027, when Independence Day is kept. Day 60 is the Saturday before Labor Day.
    expect(days("2027-06-14")).toEqual({ served: "2027-06-14", answer: "2027-07-06", plan: "2027-08-17", disclosures: "2027-08-31", order: "2027-09-07" });
    const [, answer, , , order] = firstNinety("2027-06-14");
    expect(answer!.why).toBe("21 days after service. The count ends on Monday, July 5, Independence Day, so it moves on to a day the courts are open.");
    expect(order!.why).toBe("60 days after you answer, which comes before 90 days after service. The count ends on Saturday, September 4, and the Monday after is Labor Day, so it moves on to a day the courts are open.");
  });

  it("says nothing of a move when there wasn't one", () => {
    const [, answer] = firstNinety("2027-03-01");
    expect(answer).toMatchObject({ day: "2027-03-22", landed: null, why: "21 days after service." });
  });

  it("names why the courts are closed", () => {
    const names = ["2027-01-01", "2027-01-18", "2027-02-15", "2027-05-31", "2027-06-18", "2027-06-19", "2027-07-05", "2027-09-06", "2027-10-11", "2027-11-11", "2027-11-25", "2027-12-24", "2028-12-25", "2027-06-14"].map(closed);
    expect(names).toEqual(["New Year’s Day", "Martin Luther King Jr. Day", "Washington’s Birthday", "Memorial Day", "Juneteenth", "Juneteenth", "Independence Day", "Labor Day", "Columbus Day", "Veterans Day", "Thanksgiving", "Christmas", "Christmas", null]);
    expect(closed("2027-06-20")).toBe("Sunday");
    // New Year's Day of 2028 is a Saturday, so it's kept on the Friday before, in 2027.
    expect(closed("2027-12-31")).toBe("New Year’s Day");
  });

  it("counts backward the same way", () => {
    // Ten days before Tuesday, September 14, 2027 is Saturday the 4th, so the Friday.
    expect(count("2027-09-14", -10)).toEqual({ day: "2027-09-03", landed: "2027-09-04" });
  });

  it("holds for a service on any day of ten years", () => {
    for (let d = "2026-01-01"; d < "2036-01-01"; d = addDays(d, 1)) {
      const { served, answer, plan, disclosures, order } = days(d) as Record<string, string>;
      for (const due of [answer, plan, disclosures, order]) expect(closed(due!), `${d}: ${due}`).toBeNull();
      expect(daysBetween(served!, answer!)).toBeGreaterThanOrEqual(21);
      expect(daysBetween(served!, answer!)).toBeLessThanOrEqual(25);
      expect(daysBetween(plan!, order!)).toBeGreaterThanOrEqual(21);
      expect(daysBetween(served!, order!)).toBeLessThanOrEqual(94);
      expect([served! < answer!, answer! < plan!, plan! < disclosures!, disclosures! < order!]).toEqual([true, true, true, true]);
      expect(everyDay(firstNinety(d))).toHaveLength(daysBetween(served!, order!) + 1);
    }
    // A second or two alone, longer beside the rest of the suite.
  }, 30_000);
});
