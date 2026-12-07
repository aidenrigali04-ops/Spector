import { describe, expect, it } from "vitest";
import { nextMatterNumber } from "./matter-number";

describe("nextMatterNumber", () => {
  it("follows the client's numbers, keeping the zero padding", () => {
    expect(nextMatterNumber(["1001.009", "1001.014"])).toBe("1001.015");
    expect(nextMatterNumber(["1001.099"])).toBe("1001.100");
    expect(nextMatterNumber(["1001.999"])).toBe("1001.1000");
    expect(nextMatterNumber(["1001.9", "1001.10"])).toBe("1001.11");
    expect(nextMatterNumber(["42"])).toBe("43");
    expect(nextMatterNumber(["LIT-2026-0041"])).toBe("LIT-2026-0042");
  });

  it("follows the pattern most of them share, and the latest one's on a tie", () => {
    expect(nextMatterNumber(["1001.009", "LIT-7", "1001.014"])).toBe("1001.015");
    expect(nextMatterNumber(["A-1", "B-7"])).toBe("B-8");
    expect(nextMatterNumber(["B-7", "A-1"])).toBe("A-2");
  });

  it("suggests nothing when there's no pattern to follow", () => {
    expect(nextMatterNumber([])).toBeNull();
    expect(nextMatterNumber(["ABC", "DEF."])).toBeNull();
  });

  it("counts past what a number can hold exactly", () => {
    expect(nextMatterNumber(["9007199254740993"])).toBe("9007199254740994");
  });
});
