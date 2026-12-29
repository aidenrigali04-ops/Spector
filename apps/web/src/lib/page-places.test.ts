import { describe, expect, it } from "vitest";
import { boxesOf, missesWords, unplacedIn } from "./page-places";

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

describe("unplacedIn", () => {
  const text = "Rent is due\non the first";

  it("is the words no box covers, wherever on the page they are", () => {
    expect(unplacedIn(text, WORDS)).toEqual([]);
    expect(unplacedIn(text, WORDS.filter(([start]) => start !== 5 && start !== 19))).toEqual([[5, 7], [19, 24]]);
    expect(unplacedIn("Rent is", [])).toEqual([[0, 4], [5, 7]]);
  });

  it("leaves out a mark that stands alone, and words past the end of a text that was cut", () => {
    expect(unplacedIn("Rent \u2014 due", [[0, 4, 0, 0, 1, 1], [7, 10, 2, 0, 3, 1]])).toEqual([]);
    expect(unplacedIn("Rent is", WORDS)).toEqual([]);
  });

  it("tells whether a passage has one of them", () => {
    expect(missesWords([[5, 7]], { start: 0, end: 5 })).toBe(false);
    expect(missesWords([[5, 7]], { start: 0, end: 6 })).toBe(true);
    expect(missesWords([[5, 7]], { start: 7, end: 11 })).toBe(false);
  });
});
