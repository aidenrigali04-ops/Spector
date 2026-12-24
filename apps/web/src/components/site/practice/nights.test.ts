import { describe, expect, it } from "vitest";
import { LINES, MONTHS, NIGHTS, nightName, ringOf, SUMMERS, USUAL, weekOf, WEEKS, yearOf, type Usual } from "./nights";

const his = (usual: Usual, summer: (typeof SUMMERS)[number] = 0) => yearOf(usual, summer).filter(Boolean).length;
/** Fourteen nights from a Friday, H for his and M for hers. */
const fortnight = (usual: Usual) => yearOf(usual, 0).slice(0, 14).map((x) => (x ? "H" : "M")).join("");

describe("a year of nights", () => {
  it("starts 2027 on a Friday", () => {
    expect([nightName(0), nightName(7), nightName(364)]).toEqual(["Friday, January 1", "Friday, January 8", "Friday, December 31"]);
  });

  it("counts each schedule", () => {
    expect(Object.fromEntries((Object.keys(USUAL) as Usual[]).map((u) => [u, his(u)]))).toEqual({ weekends: 52, mondays: 78, wednesdays: 104, fives: 182, twos: 182, turns: 182 });
  });

  it("follows the pattern its name says", () => {
    // Friday to Thursday, twice.
    expect(fortnight("weekends")).toBe("MMMMMMMHHMMMMM");
    expect(fortnight("mondays")).toBe("MMMMMMMHHHMMMM");
    expect(fortnight("wednesdays")).toBe("MMMMMHMHHMMMHM");
    expect(fortnight("turns")).toBe("MMMMMMMHHHHHHH");
    // From a Monday: two with her, two with him, five and five over the fortnight.
    expect(yearOf("fives", 0).slice(3, 17).map((x) => (x ? "H" : "M")).join("")).toBe("MMHHHHHMMHHMMM");
    // Two, two, three, then the same the other way round.
    expect(yearOf("twos", 0).slice(3, 17).map((x) => (x ? "H" : "M")).join("")).toBe("HHMMHHHMMHHMMM");
  });

  it("gives each parent the same number of summer weeks, whatever the schedule", () => {
    for (const weeks of SUMMERS) {
      const year = yearOf("weekends", weeks);
      expect(year.slice(182, 182 + weeks * 7).every(Boolean)).toBe(true);
      expect(year.slice(210, 210 + weeks * 7).some(Boolean)).toBe(false);
    }
    expect([nightName(182), nightName(210)]).toEqual(["Friday, July 2", "Friday, July 30"]);
    expect(his("wednesdays", 2)).toBe(110);
  });

  it("hands one night over, and back", () => {
    const year = yearOf("weekends", 0, new Set([0, 7]));
    expect([year[0], year[7]]).toEqual([true, false]);
  });

  it("gives every night a place of its own in the dome", () => {
    const places = new Set(Array.from({ length: NIGHTS }, (_, n) => `${weekOf(n)}-${ringOf(n)}`));
    expect(places.size).toBe(NIGHTS);
    expect(WEEKS).toBe(53);
    expect(MONTHS.map((m) => nightName(m.night).split(", ")[1])).toEqual(MONTHS.map((m) => `${m.name} 1`));
  });

  it("lists the states' lines in order", () => {
    expect(LINES.map((l) => l.nights)).toEqual([73, 104, 123, 146]);
    // Florida's is a share: 20 percent of 365.
    expect(LINES[0]!.nights).toBe(365 * 0.2);
  });
});
