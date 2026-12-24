import { describe, expect, it } from "vitest";
import { AS_DEEDED, deed, FARM } from "./lot";
import { attempt, clearest, clockwise, fit, judge, sayArea, square } from "./plan";
import { corners } from "./survey";

const SQUARE = "Beginning at a pin; thence North 100 feet; thence East 100 feet; thence South 100 feet; thence West 100 feet to the point of beginning.";

describe("what the checker says", () => {
  it("closes the sample lot, and finds the one line that opened it", () => {
    const good = judge(deed(AS_DEEDED));
    expect([good.say, good.more]).toEqual(["It closes.", "It’s 873.48 feet around, with 1.11 acres inside."]);
    const text = deed(AS_DEEDED.map((f, i) => (i === 3 ? f + 20 : f)));
    const bad = judge(text);
    expect([bad.say, bad.more]).toEqual(["It misses by 20.00 feet.", "The fourth line would close it at 213.83 feet."]);
    expect(attempt(text, bad.tries[0]!)).toBe(deed(AS_DEEDED));
  });
  it("finds the line of the old farm that was copied East for West", () => {
    const p = judge(FARM);
    expect(p.sides).toHaveLength(6);
    expect([p.say, p.more]).toEqual(["It misses by 410.24 feet.", "The fifth line would close it if it ran South 56° West."]);
    const right = judge(attempt(FARM, p.tries[0]!));
    expect([right.say, right.more]).toEqual(["It closes to within 0.14 feet.", "It’s 2,673.00 feet around, with 11.00 acres inside."]);
  });
  it("keeps the measure the line is written in", () => {
    const text = attempt(FARM, judge(FARM).tries[0]!).replace("47 rods", "41 rods");
    const p = judge(text);
    expect(p.tries.map((t) => t.put)).toEqual(["47 rods"]);
    // A gap of a few feet can have more than one explanation, and all of them are offered.
    expect(judge(FARM.replace("East, 15 rods", "West, 15 rods").replace("33 rods", "33.2 rods")).tries.map((t) => t.put)).toContain("33 rods");
  });
  it("offers each side of a rectangle that would explain the gap", () => {
    const p = judge(SQUARE.replace("East 100", "East 110"));
    expect(p.more).toBe("Any one of these would close it.");
    expect(p.tries.map((t) => [t.side, t.put])).toEqual([
      [1, "100 feet"],
      [3, "110 feet"],
    ]);
  });
  it("works out the one line that has no numbers", () => {
    const open = judge("Beginning at a pin; thence North 100 feet; thence East 100 feet; thence South 100 feet; thence to the point of beginning.");
    expect([open.say, open.more]).toEqual(["The last line has no numbers.", "To come home, it runs due west, for 100.00 feet."]);
    expect(open.sides.map((s) => s.call)).toEqual([0, 1, 2, null]);
    const text = "Beginning at a pin; thence North 100 feet; thence East 100 feet; thence South 100 feet; thence to the point of beginning.";
    expect(judge(attempt(text, open.tries[0]!)).say).toBe("It closes.");
    const creek = judge("Beginning at a pin; thence North 100 feet; thence easterly along the creek to a stone; thence South 100 feet; thence West 100 feet to the point of beginning.");
    expect([creek.say, creek.more]).toEqual(["One line has no numbers.", "It’s underlined. If the others are right, it runs due east, for 100.00 feet."]);
    expect(creek.sides.map((s) => s.call)).toEqual([0, null, 1, 2]);
    expect(creek.closes).toBe(true);
  });
  it("doesn't guess when more than one is missing", () => {
    const p = judge("Beginning at a pin; thence North 100 feet; thence along the creek to a stone; thence South 90 feet; thence by the wall to the road; thence West 100 feet to the point of beginning.");
    expect([p.say, p.tries]).toEqual(["Two lines have no numbers.", []]);
  });
  it("says so when the acres don't match the lines", () => {
    expect(judge(SQUARE.replace("point of beginning.", "point of beginning, containing 0.23 acres.")).more).toBe("It’s 400.00 feet around, with 10,000 square feet inside.");
    expect(judge(SQUARE.replace("point of beginning.", "point of beginning, containing 1.5 acres.")).more).toBe("It’s 400.00 feet around, with 10,000 square feet inside. The words say 1.5 acres.");
  });
  it("walks the first of two pieces, and says there are two", () => {
    const p = judge(`${SQUARE} Also another piece, ${SQUARE.toLowerCase()}`);
    expect(p.sides).toHaveLength(4);
    expect(p.more).toMatch(/There are 2 pieces of land in these words, and this is the first\.$/);
  });
  it("tells a lot on a map, and a piece of a section, from a walk", () => {
    expect(judge("Lot 7, Block 2, Lark Hill Addition, Lake County, Minnesota").more).toMatch(/recorded map/);
    expect(judge("The north half of the southeast quarter of Section 12, Township 2 North, Range 3 West").more).toMatch(/halves and quarters/);
    expect(judge("my grandmother's field").say).toBe("There are no lines here yet.");
    expect(judge("  ").say).toBe("Paste a legal description.");
  });
  it("points at the last line when a big piece of the walk is missing", () => {
    expect(judge("Beginning at a pin; thence North 100 feet; thence N 80° E 210 feet; thence S 12° E 97 feet").more).toMatch(/^If a line is missing at the end, it runs /);
  });
});

describe("the drawing", () => {
  it("fits any walk in its box, and squares the paper in round feet", () => {
    const points = corners(judge(FARM).sides);
    const f = fit(points, 620, 480, { x: 60, top: 50, bottom: 50 });
    for (const p of points) {
      const [x, y] = f.at(p);
      expect(x).toBeGreaterThanOrEqual(59.9);
      expect(x).toBeLessThanOrEqual(560.1);
      expect(y).toBeGreaterThanOrEqual(49.9);
      expect(y).toBeLessThanOrEqual(430.1);
    }
    expect(square(1.4, 24)).toBe(20);
    expect(square(0.3, 24)).toBe(100);
    expect(square(40, 24)).toBe(1);
  });
  it("knows which side is out", () => {
    expect(clockwise(corners(judge(SQUARE).sides))).toBe(true);
    expect(clockwise([[0, 0], [10, 0], [10, 10], [0, 10]])).toBe(false);
  });
  it("puts a label where there's room for it", () => {
    const line = [0, 25, 50, 75, 100].map((x): [number, number] => [100 + x, 100]);
    const half = { w: 40, h: 10 };
    const box = { w: 300, h: 200 };
    // On the line, then well under it.
    expect(clearest([[150, 104], [150, 130]], half, line, box)).toMatchObject({ x: 150, y: 130 });
    // Never over the edge.
    expect(clearest([[5, 150]], half, line, box)).toMatchObject({ x: 50, y: 150 });
  });
  it("gives small lots in square feet", () => {
    expect(sayArea(0.17)).toBe("7,405 square feet");
    expect(sayArea(11)).toBe("11.00 acres");
  });
});
