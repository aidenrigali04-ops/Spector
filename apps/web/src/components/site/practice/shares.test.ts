import { describe, expect, it } from "vitest";
import { DEAL, founders, owners, percents, safeShare, STEPS, told, trouble, type Deal } from "./shares";

const of = (d: Deal, at: (typeof STEPS)[number]) => Object.fromEntries(owners(d, at).map((o, i) => [o.id, percents(owners(d, at))[i]]));

describe("who owns the company", () => {
  it("cuts it again with every paper", () => {
    expect(of(DEAL, "charter")).toEqual({ nobody: 100 });
    expect(of(DEAL, "founders")).toEqual({ first: 60, second: 40 });
    expect(of(DEAL, "plan")).toEqual({ first: 54, second: 36, pool: 10 });
    expect(of(DEAL, "safe")).toEqual({ first: 48.6, second: 32.4, pool: 9, safe: 10 });
    expect(of(DEAL, "round")).toEqual({ first: 38.9, second: 25.9, pool: 7.2, safe: 8, round: 20 });
  });

  it("always adds up to the whole company", () => {
    for (const at of STEPS)
      for (const d of [DEAL, { ...DEAL, first: 33, pool: 7 }, { ...DEAL, angel: 333_333, cap: 7_777_777 }, { ...DEAL, round: 1_234_567, pre: 9_876_543 }]) {
        expect(owners(d, at).reduce((n, o) => n + o.share, 0)).toBeCloseTo(1, 10);
        expect(percents(owners(d, at)).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6);
      }
  });

  it("converts the SAFE at its cap, or at the round's price when that's lower", () => {
    expect(safeShare(DEAL, "round")).toBeCloseTo(0.1);
    // Worth less than the cap: the angel is counted at the round's price.
    expect(safeShare({ ...DEAL, pre: 4_000_000 }, "round")).toBeCloseTo(0.125);
    expect(told({ ...DEAL, pre: 4_000_000 }, "round").why).toContain("The round is priced under the cap");
    expect(told(DEAL, "round").why).not.toContain("under the cap");
  });

  it("says what each paper cost the founders", () => {
    expect(told(DEAL, "founders").say).toBe("Kai has 60%, June has 40%.");
    expect(told(DEAL, "plan").say).toBe("The founders go from 100% to 90%.");
    expect(told(DEAL, "safe").say).toBe("The founders go from 90% to 81%.");
    expect(told(DEAL, "safe").why).toMatch(/^\$500,000 is 10% of \$5,000,000\./);
    expect(told(DEAL, "round").say).toBe("The founders go from 81% to 64.8%.");
    expect(told(DEAL, "round").why).toMatch(/^\$4,000,000 is 20% of the \$20,000,000/);
    expect(founders(DEAL, "charter")).toBe(0);
  });

  it("says what's wrong when the numbers can't work", () => {
    for (const at of STEPS) expect(trouble(DEAL, at)).toBeNull();
    expect(trouble({ ...DEAL, cap: 400_000 }, "safe")).toBe("The cap has to be more than the money going in.");
    expect(trouble({ ...DEAL, pool: 80 }, "plan")).toMatch(/50%/);
    expect(trouble({ ...DEAL, first: 0 }, "founders")).toMatch(/99%/);
    expect(trouble({ ...DEAL, pre: 300_000 }, "round")).toMatch(/worth more/);
  });
});
