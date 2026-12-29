import { describe, expect, it } from "vitest";
import { AGING, agingDueRange, agingKey, formatRate, lastTwelveMonths, moneyTicks, parseOverviewPeriod, periodStart, ratePermille, shortMoney, workAgeKey } from "./overview";

const TODAY = "2026-12-28";

describe("the billing overview", () => {
  it("groups what is owed by days past due, and each group's due dates are exactly its own", () => {
    expect([-5, 0, 1, 30, 31, 60, 61, 90, 91, 400].map(agingKey)).toEqual(["current", "current", "d1_30", "d1_30", "d31_60", "d31_60", "d61_90", "d61_90", "over_90", "over_90"]);
    expect(agingDueRange("current", TODAY)).toEqual({ dueFrom: TODAY, dueTo: null });
    expect(agingDueRange("d1_30", TODAY)).toEqual({ dueFrom: "2026-11-28", dueTo: "2026-12-27" });
    expect(agingDueRange("over_90", TODAY)).toEqual({ dueFrom: null, dueTo: "2026-09-28" });
    // No day falls in two groups, or between them.
    for (let past = -40; past <= 200; past++) {
      const due = new Date(Date.parse(`${TODAY}T00:00:00Z`) - past * 86_400_000).toISOString().slice(0, 10);
      const holding = AGING.filter(({ key }) => {
        const r = agingDueRange(key, TODAY);
        return (r.dueFrom === null || due >= r.dueFrom) && (r.dueTo === null || due <= r.dueTo);
      });
      expect(holding.map((a) => a.key)).toEqual([agingKey(past)]);
    }
  });

  it("groups work by how long ago it was done", () => {
    expect([0, 30, 31, 60, 61, 90, 91].map(workAgeKey)).toEqual(["w0_30", "w0_30", "w31_60", "w31_60", "w61_90", "w61_90", "over_90"]);
  });

  it("knows its months and periods", () => {
    expect(lastTwelveMonths(TODAY)).toEqual(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(lastTwelveMonths("2027-03-31")[0]).toBe("2026-04");
    expect(periodStart("months12", "2027-03-31")).toBe("2026-04-01");
    expect(periodStart("year", TODAY)).toBe("2026-01-01");
    expect(periodStart("days90", TODAY)).toBe("2026-09-30");
    expect([parseOverviewPeriod("year"), parseOverviewPeriod("nonsense"), parseOverviewPeriod(undefined)]).toEqual(["year", "months12", "months12"]);
  });

  it("gives a rate of something, and none of nothing", () => {
    expect(formatRate(ratePermille(925, 1000))).toBe("92.5%");
    expect(formatRate(ratePermille(1, 1))).toBe("100%");
    expect(formatRate(ratePermille(0, 5))).toBe("0%");
    expect(formatRate(ratePermille(5, 0))).toBe("—");
  });

  it("puts round amounts up the side of a chart", () => {
    expect(moneyTicks(0)).toEqual([0]);
    expect(moneyTicks(700_000)).toEqual([0, 200_000, 400_000, 600_000, 800_000]);
    expect(moneyTicks(1_000_000)).toEqual([0, 250_000, 500_000, 750_000, 1_000_000]);
    for (const n of [1, 99, 12_345, 987_654_321]) {
      const ticks = moneyTicks(n);
      expect(ticks.length).toBeLessThanOrEqual(5);
      expect(ticks.at(-1)!).toBeGreaterThanOrEqual(n);
    }
    expect([0, 50_000, 250_000, 1_000_000, 123_456_789, -250_000].map(shortMoney)).toEqual(["$0", "$500", "$2.5K", "$10K", "$1.2M", "−$2.5K"]);
  });
});
