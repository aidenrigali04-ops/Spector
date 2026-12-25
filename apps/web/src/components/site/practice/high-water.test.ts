import { describe, expect, it } from "vitest";
import { HIGHEST, precedent, SIGNED, TOP } from "./high-water";

describe("how high the client has gone", () => {
  it("answers for every level the staff has, from the contract nearest to it", () => {
    for (let n = 1; n <= TOP; n++) {
      const p = precedent(n);
      expect(p.gone).toBe(n <= HIGHEST.months);
      expect(p.from.months >= n || p.from === HIGHEST).toBe(true);
      // No contract sits between the one it names and the level.
      expect(SIGNED.some((s) => s.months >= n && s.months < p.from.months)).toBe(false);
      expect(p.say).not.toMatch(/undefined|NaN/);
    }
  });

  it("says it the way a person would", () => {
    expect(precedent(3).say).toBe("Yes, every time. The lowest cap they’ve signed is 6 months, for Brightline Freight.");
    expect(precedent(10).say).toBe("Yes, in three of five contracts. The closest is Ferrous Marine, at 12 months.");
    expect(precedent(18).say).toBe("Yes, in two of five contracts. Pike Instruments got exactly this.");
    expect(precedent(20).say).toBe("Once. Hollis Subsea got 24 months, the most they’ve ever agreed to.");
    expect(precedent(24).say).toBe("Once, for Hollis Subsea. It’s the most they’ve ever agreed to.");
    expect(precedent(25).say).toBe("No. That’s 1 month more than they’ve ever agreed to. The most was 24 months, for Hollis Subsea.");
  });
});
