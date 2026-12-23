import { describe, expect, it } from "vitest";
import { clock, fits, fromQuery, levers, LIMITS, pace, START, stretch, tenths, toQuery, workOut } from "./hours";

describe("the billable hours calculator", () => {
  it("agrees with the day Yale's guide works through", () => {
    // Ten hours at work, 7.5 of them billable, over 47 weeks of five days is 1,762 (1,762.5) billed.
    const d = workOut({ ...START, target: 1762.5 });
    expect(d.days).toBe(235);
    expect(d.bill).toBeCloseTo(7.5, 5);
    expect(d.atWork).toBeCloseTo(10, 5);
    expect(clock(d.leave)).toBe("6:30 PM");
  });

  it("asks for more recorded hours when the target counts invoiced ones", () => {
    const d = workOut({ ...START, target: 1760, keep: 88, invoiced: true });
    expect(d.record).toBeCloseTo(2000, 5);
    expect(d.invoiced).toBeCloseTo(1760, 5);
    expect(d.worth).toBeCloseTo(1760 * START.rate, 5);
    expect(workOut({ ...START, target: 1760, keep: 88 }).record).toBe(1760);
  });

  it("ranks what gets you home sooner, and leaves out what can't be done", () => {
    const all = levers(START);
    expect(all).toHaveLength(5);
    expect(all.every((l) => l.saves > 0)).toBe(true);
    expect(all.map((l) => l.saves)).toEqual([...all.map((l) => l.saves)].sort((a, b) => b - a));
    const none = levers({ ...START, share: 98, off: 0, days: 7, target: LIMITS.target.min }).map((l) => l.id);
    expect(none).toEqual(["notes"]);
  });

  it("says where a year in progress stands", () => {
    // July 2 is day 183 of 2026: 182 of its 365 are gone.
    const even = pace(START, (1800 * 182) / 365, "2026-07-02")!;
    expect(even.ahead).toBeCloseTo(0, 5);
    expect(even.bill).toBeCloseTo(workOut(START).bill, 5);
    const behind = pace(START, 700, "2026-07-02")!;
    expect(behind.ahead).toBeLessThan(-190);
    expect(behind.bill).toBeGreaterThan(even.bill);
    expect(pace(START, 1900, "2026-11-01")!.bill).toBe(0);
    expect(pace(START, 100, "")).toBeNull();
  });

  it("writes times and hours the way a person would", () => {
    expect(clock(0)).toBe("12:00 AM");
    expect(clock(12 * 60)).toBe("12:00 PM");
    expect(clock(1123)).toBe("6:45 PM");
    expect(clock(1439)).toBe("12:00 AM");
    expect(tenths(7.66)).toBe("7.7");
    expect(stretch(255)).toBe("4 hours 15 minutes");
    expect(stretch(60)).toBe("1 hour");
    expect(stretch(20)).toBe("20 minutes");
  });

  it("goes into the address and comes back the same", () => {
    expect(toQuery(START)).toBe("");
    const p = { ...START, target: 1935, off: 6.5, share: 68, start: 540, rate: 425, invoiced: true };
    expect(fromQuery(toQuery(p))).toEqual(p);
    // A link someone has edited can't break the page.
    expect(fromQuery("?target=99999&billable=0&weeks-off=abc&days=4.4")).toEqual({ ...START, target: LIMITS.target.max, share: LIMITS.share.min, days: 4 });
    expect(fits("target", Number.NaN)).toBe(false);
  });
});
