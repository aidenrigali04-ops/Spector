import { describe, expect, it } from "vitest";
import { ASKS, LEASES, lit, WINDOWS, type Ask } from "./leases";

const JANUARY = Date.UTC(2027, 0, 1);

describe("the building's leases", () => {
  it("lights a window for every year that's left, counted from January 2027", () => {
    for (const l of LEASES) {
      const [, day] = l.cells.left.says.match(/^Ends (.+)$/)!;
      const years = (Date.parse(`${day} UTC`) - JANUARY) / (365.25 * 86_400_000);
      expect(Math.max(1, Math.round(years)), l.tenant).toBe(l.cells.left.n);
    }
  });
  it("lights what the answer says", () => {
    for (const l of LEASES) {
      const { rise, notice } = l.cells;
      if (rise.n === null) expect(rise.says).toBe("No limit");
      else expect(rise.says).toContain(`${rise.n}%`);
      expect(notice.says).toBe(`${notice.n} months before`);
      expect(lit(rise)).toBeLessThanOrEqual(WINDOWS);
    }
  });
  it("points at the leases each finding is about", () => {
    const about = (ask: Ask) => ASKS[ask].rows.map((i) => LEASES[i]!);
    expect(about("left").every((l) => l.cells.left.n === 1)).toBe(true);
    expect(LEASES.filter((l) => l.cells.left.n === 1)).toHaveLength(ASKS.left.rows.length);
    expect(LEASES.filter((l) => l.cells.rise.n === null)).toEqual(about("rise"));
    const months = LEASES.map((l) => l.cells.notice.n!);
    expect(about("notice").map((l) => l.cells.notice.n)).toEqual([Math.max(...months), Math.min(...months)]);
  });
});
