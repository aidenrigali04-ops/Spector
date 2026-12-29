import { describe, expect, it } from "vitest";
import { boxesOf } from "./page-places";

/** Which boxes cover a stretch of a page's text. */

// "Rent is due\non the first": two lines of words, 100 high.
const WORDS = [
  [0, 4, 1000, 1000, 1400, 1100],
  [5, 7, 1450, 1010, 1600, 1100],
  [8, 11, 1650, 1000, 1900, 1120],
  [12, 14, 1000, 1200, 1150, 1300],
  [15, 18, 1200, 1200, 1500, 1300],
  [19, 24, 1550, 1200, 1900, 1300],
] as const;

describe("boxesOf", () => {
  it("is one box to a line, over the words the passage touches", () => {
    expect(boxesOf(WORDS, { start: 5, end: 18 })).toEqual([
      { left: 1450, top: 1000, right: 1900, bottom: 1120 },
      { left: 1000, top: 1200, right: 1500, bottom: 1300 },
    ]);
  });

  it("takes the whole word when the passage is a part of one, and nothing beside it", () => {
    expect(boxesOf(WORDS, { start: 20, end: 22 })).toEqual([{ left: 1550, top: 1200, right: 1900, bottom: 1300 }]);
    expect(boxesOf(WORDS, { start: 4, end: 5 })).toEqual([]);
    expect(boxesOf([], { start: 0, end: 4 })).toEqual([]);
  });

  it("starts again for a word that stands before the last one on its line: another column", () => {
    const columns = [
      [0, 4, 5000, 1000, 5400, 1100],
      [5, 9, 1000, 1000, 1400, 1100],
    ] as const;
    expect(boxesOf(columns, { start: 0, end: 9 })).toHaveLength(2);
  });
});
