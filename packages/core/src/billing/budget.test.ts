import { describe, expect, it } from "vitest";
import { budgetState } from "./budget";

describe("a matter's fee budget", () => {
  it("is near from 80% and over once it is all used", () => {
    expect(budgetState(0, 10_000_00)).toEqual({ state: "under", percent: 0, leftCents: 10_000_00 });
    expect(budgetState(7_999_99, 10_000_00)).toEqual({ state: "under", percent: 79, leftCents: 2_000_01 });
    expect(budgetState(8_000_00, 10_000_00)).toEqual({ state: "near", percent: 80, leftCents: 2_000_00 });
    expect(budgetState(9_999_99, 10_000_00)).toEqual({ state: "near", percent: 99, leftCents: 1 });
    expect(budgetState(10_000_00, 10_000_00)).toEqual({ state: "over", percent: 100, leftCents: 0 });
    expect(budgetState(11_250_00, 10_000_00)).toEqual({ state: "over", percent: 112, leftCents: -1_250_00 });
  });

  it("keeps the marks to the cent on amounts that don't divide", () => {
    // 80% of $0.33 is 26.4 cents: 26 is under it, 27 is past it.
    expect(budgetState(26, 33).state).toBe("under");
    expect(budgetState(27, 33).state).toBe("near");
    expect(budgetState(9_999_999_999, 9_999_999_999)).toEqual({ state: "over", percent: 100, leftCents: 0 });
  });
});
