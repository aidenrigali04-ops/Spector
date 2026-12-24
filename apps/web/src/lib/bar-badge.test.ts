import { describe, expect, it } from "vitest";
import { badgeLine, badgeSvg } from "./bar-badge";

const list = (codes: string[]) => codes.join(" and ");
const width = (svg: string) => Number(/width="(\d+)"/.exec(svg)![1]);

describe("the badge for a lawyer's website", () => {
  it("names up to three states, and counts more", () => {
    expect(badgeLine(["New York", "New Jersey"], list)).toBe("New York and New Jersey, by Spector");
    expect(badgeLine(["A", "B", "C", "D"], list)).toBe("4 states, by Spector");
  });

  it("is as wide as its words, and holds them to that width in any typeface", () => {
    const short = badgeSvg("Ohio, by Spector");
    const long = badgeSvg("North Carolina, Massachusetts and West Virginia, by Spector");
    expect(width(short)).toBeGreaterThan(190);
    expect(width(long)).toBeGreaterThan(width(short) + 100);
    for (const [, length] of long.matchAll(/textLength="([\d.]+)"/g)) expect(50 + Number(length)).toBeLessThan(width(long) - 10);
  });

  it("can't be broken by a name", () => {
    expect(badgeSvg('<b>"&, by Spector')).toContain("&lt;b&gt;&quot;&amp;, by Spector");
  });
});
