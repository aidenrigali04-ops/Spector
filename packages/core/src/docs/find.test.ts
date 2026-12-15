import { describe, expect, it, vi } from "vitest";
import {
  FIND_BUDGET_MS,
  MAX_MATCHES,
  REPLACE_ALL_BUDGET_MS,
  STAND_IN,
  findMatches as findMatchesNow,
  findPattern,
  lineAround,
  searchText,
  type FindOutcome,
  type TextRange,
} from "./find";

/*
 * Find, as Google Docs' Find and replace: plain text or a regular expression, Match case or not.
 * The review's focus: an expression that can't be read, or that matches empty text, never crashes
 * and never loops.
 */

const plain = { matchCase: false, regex: false };
const exact = { matchCase: true, regex: false };
const regex = { matchCase: false, regex: true };
/** A clock that stands still, so a slow machine never cuts a test's search short. */
const still = () => 0;
/** findMatches, on that clock unless a test brings its own. */
const findMatches: typeof findMatchesNow = (text, query, options, now = still) =>
  findMatchesNow(text, query, options, now);

const ranges = (result: ReturnType<typeof findMatches>): TextRange[] => {
  if (!Array.isArray(result)) throw new Error(`Expected matches, got ${JSON.stringify(result)}`);
  return result;
};
const outcome = (result: ReturnType<typeof searchText>): FindOutcome => {
  if ("error" in result) throw new Error("Expected an outcome, got invalid");
  return result;
};

describe("findMatches", () => {
  it("finds the query wherever it is, case-blind unless Match case", () => {
    expect(findMatches("Cure the breach; cure it. CURE", "cure", plain)).toEqual([
      { from: 0, to: 4 },
      { from: 17, to: 21 },
      { from: 26, to: 30 },
    ]);
    expect(findMatches("Cure the breach; cure it. CURE", "cure", exact)).toEqual([
      { from: 17, to: 21 },
    ]);
  });

  it("finds nothing for an empty query", () => {
    expect(findMatches("anything", "", plain)).toEqual([]);
    expect(findMatches("anything", "", regex)).toEqual([]);
  });

  it("takes the query as typed unless Use regular expressions: ( . $ ? are only characters", () => {
    const text = "The fee (net) is $5.00? Yes, abc.";
    expect(findMatches(text, "(net)", plain)).toEqual([{ from: 8, to: 13 }]);
    expect(findMatches(text, "$5.00?", plain)).toEqual([{ from: 17, to: 23 }]);
    expect(findMatches(text, "a.c", plain)).toEqual([]);
    expect(findMatches(text, "a.c", regex)).toEqual([{ from: 29, to: 32 }]);
    expect(findMatches("a-b [c] {d} |e| \\f /g/", "[c] {d} |e| \\f /g/", plain)).toEqual([
      { from: 4, to: 22 },
    ]);
  });

  it("says an expression that can't be read is invalid, never throws: (", () => {
    expect(findMatches("a (b) c", "(", regex)).toEqual({ error: "invalid" });
    expect(findMatches("a (b) c", "[a", regex)).toEqual({ error: "invalid" });
    expect(findMatches("a (b) c", "a{2,1}", regex)).toEqual({ error: "invalid" });
    // As plain text it's only a bracket.
    expect(findMatches("a (b) c", "(", plain)).toEqual([{ from: 2, to: 3 }]);
  });

  it("never loops on an expression that matches empty text: ^ and \\b find nothing, .* only whole lines", () => {
    expect(findMatches("one\ntwo", "^", regex)).toEqual([]);
    expect(findMatches("one two", "\\b", regex)).toEqual([]);
    expect(findMatches("aaa", "x*", regex)).toEqual([]);
    expect(findMatches("", ".*", regex)).toEqual([]);
    expect(findMatches("one\n\ntwo", ".*", regex)).toEqual([
      { from: 0, to: 3 },
      { from: 5, to: 8 },
    ]);
    expect(findMatches("cure secure cured cure", "\\bcure\\b", regex)).toEqual([
      { from: 0, to: 4 },
      { from: 18, to: 22 },
    ]);
    // ^ and $ are where each line starts and ends.
    expect(findMatches("Notice\nNotice given", "^Notice$", regex)).toEqual([{ from: 0, to: 6 }]);
  });

  it("never runs a match from one line into the next, as Google Docs' never crosses a paragraph", () => {
    expect(findMatches("foo\nbar", "o\\nb", regex)).toEqual([]);
    expect(findMatches("foo\nbar", "o\\sb", regex)).toEqual([]);
    expect(findMatches("foo\nbar", "[^z]+", regex)).toEqual([
      { from: 0, to: 3 },
      { from: 4, to: 7 },
    ]);
  });

  it("with Match case off ignores case, not accents: é is not e", () => {
    expect(findMatches("Café, CAFÉ, cafe", "café", plain)).toEqual([
      { from: 0, to: 4 },
      { from: 6, to: 10 },
    ]);
    expect(findMatches("Café, CAFÉ, cafe", "cafe", plain)).toEqual([{ from: 12, to: 16 }]);
    expect(findMatches("Café, CAFÉ, cafe", "CAF[EÉ]", regex)).toEqual([
      { from: 0, to: 4 },
      { from: 6, to: 10 },
      { from: 12, to: 16 },
    ]);
  });

  it("doesn't overlap matches", () => {
    expect(findMatches("aaaa", "aa", plain)).toEqual([
      { from: 0, to: 2 },
      { from: 2, to: 4 },
    ]);
  });

  it("counts places in the text's own units, so an emoji before a match moves it by two", () => {
    expect(findMatches("👍 cure", "cure", plain)).toEqual([{ from: 3, to: 7 }]);
    expect(findMatches("👍 cure", ".", regex)).toEqual([
      { from: 0, to: 2 },
      { from: 2, to: 3 },
      { from: 3, to: 4 },
      { from: 4, to: 5 },
      { from: 5, to: 6 },
      { from: 6, to: 7 },
    ]);
  });

  it("stops at 10,000 matches and returns the first 10,000", () => {
    expect(MAX_MATCHES).toBe(10_000);
    const found = ranges(findMatches("x ".repeat(10_001), "x", plain, still));
    expect(found).toHaveLength(10_000);
    expect(found[0]).toEqual({ from: 0, to: 1 });
    expect(found.at(-1)).toEqual({ from: 19_998, to: 19_999 });
  });

  it("returns what it found by then when the search takes longer than 50 ms", () => {
    expect(FIND_BUDGET_MS).toBe(50);
    const text = "cure ".repeat(100);
    const all = ranges(findMatches(text, "cure", plain, still));
    expect(all).toHaveLength(100);

    // Every look at the clock is 10 ms after the last.
    let now = 0;
    const found = ranges(findMatches(text, "cure", plain, () => (now += 10)));
    expect(found.length).toBeGreaterThan(0);
    expect(found.length).toBeLessThan(100);
    expect(found).toEqual(all.slice(0, found.length));
  });

  it("looks at the clock on every line, so lines without a match can't run past the budget", () => {
    const text = `${"no match here\n".repeat(1_000)}cure`;
    expect(findMatches(text, "cure", plain, still)).toEqual([{ from: 14_000, to: 14_004 }]);
    // The budget runs out long before the last line.
    let now = 0;
    expect(findMatches(text, "cure", plain, () => (now += 10))).toEqual([]);
  });
});

describe("searchText", () => {
  it("says a search that reached the end wasn't cut short", () => {
    expect(searchText("cure the breach; cure it", "cure", plain, still)).toEqual({
      matches: [
        { from: 0, to: 4 },
        { from: 17, to: 21 },
      ],
      cut: false,
    });
    expect(searchText("anything", "", plain)).toEqual({ matches: [], cut: false });
    expect(searchText("a (b) c", "(", regex)).toEqual({ error: "invalid" });
  });

  it("says it was cut short at 10,000 matches, and not at exactly 10,000", () => {
    const over = outcome(searchText("x ".repeat(10_001), "x", plain, still));
    expect(over.matches).toHaveLength(10_000);
    expect(over.cut).toBe(true);
    const exactly = outcome(searchText("x ".repeat(10_000), "x", plain, still));
    expect(exactly.matches).toHaveLength(10_000);
    expect(exactly.cut).toBe(false);
  });

  it("says it was cut short when the time ran out", () => {
    let now = 0;
    const found = outcome(searchText("cure ".repeat(100), "cure", plain, () => (now += 10)));
    expect(found.cut).toBe(true);
    expect(found.matches.length).toBeLessThan(100);
  });

  it("runs as long as the budget it's given: Replace all's is far longer than find's, but not endless", () => {
    expect(REPLACE_ALL_BUDGET_MS).toBe(2_000);
    let now = 0;
    const tick = () => (now += 10);
    const replaceAll = outcome(
      searchText("cure ".repeat(100), "cure", plain, tick, REPLACE_ALL_BUDGET_MS),
    );
    expect(replaceAll).toEqual(expect.objectContaining({ cut: false }));
    expect(replaceAll.matches).toHaveLength(100);
    now = 0;
    const slow = outcome(
      searchText("cure ".repeat(500), "cure", plain, tick, REPLACE_ALL_BUDGET_MS),
    );
    expect(slow.cut).toBe(true);
    expect(slow.matches.length).toBeLessThan(500);
  });

  it("returns what it found, cut short, when the expression engine throws mid-search, and never throws", () => {
    const exec = RegExp.prototype.exec;
    let calls = 0;
    const spy = vi.spyOn(RegExp.prototype, "exec").mockImplementation(function (
      this: RegExp,
      line: string,
    ) {
      // The third look for "a" overflows, as a runaway expression's backtracking can.
      if (this.source === "a" && ++calls === 3)
        throw new RangeError("Maximum call stack size exceeded");
      return exec.call(this, line);
    });
    try {
      expect(searchText("a a a a", "a", regex, still)).toEqual({
        matches: [
          { from: 0, to: 1 },
          { from: 2, to: 3 },
        ],
        cut: true,
      });
    } finally {
      spy.mockRestore();
    }
    expect(calls).toBe(3);
  });

  it("never takes in an object's stand-in (a chip, U+FFFC): it ends a line, so no Replace removes one", () => {
    const text = "Pay \uFFFC by Friday";
    expect(findMatches(text, ".", regex)).not.toContainEqual({ from: 4, to: 5 });
    expect(findMatches(text, ".*", regex)).toEqual([
      { from: 0, to: 4 },
      { from: 5, to: 15 },
    ]);
    expect(findMatches(text, "\\s\\S\\s", regex)).toEqual([]);
    expect(findMatches(text, "\uFFFC", plain)).toEqual([]);
  });
});

describe("lineAround", () => {
  it("is the line a range is in, ended by a line break or an object's stand-in", () => {
    expect(lineAround("one\ntwo three", 8, 13)).toEqual({ start: 4, end: 13 });
    expect(lineAround("Pay \uFFFC by Friday", 9, 15)).toEqual({ start: 5, end: 15 });
    expect(lineAround("Pay \uFFFC by Friday", 0, 3)).toEqual({ start: 0, end: 4 });
  });

  it("keeps to the text's own edges and to a break right beside the range", () => {
    expect(lineAround("\nterm", 1, 5)).toEqual({ start: 1, end: 5 });
    expect(lineAround("term\n", 0, 4)).toEqual({ start: 0, end: 4 });
    expect(lineAround("a\uFFFCb\nc", 2, 3)).toEqual({ start: 2, end: 3 });
    expect(lineAround("only line", 5, 9)).toEqual({ start: 0, end: 9 });
    // A chip in another paragraph doesn't touch this one's edges.
    expect(lineAround("a￼\nterm\nb￼", 3, 7)).toEqual({ start: 3, end: 7 });
  });

  it("uses the one stand-in the text index writes", () => {
    expect(STAND_IN).toBe("\uFFFC");
  });
});

describe("findPattern", () => {
  it("is the query as a global regular expression, case-blind unless Match case; null when empty", () => {
    const pattern = findPattern("(\\d+) days", regex);
    expect(pattern).toBeInstanceOf(RegExp);
    expect((pattern as RegExp).flags).toContain("g");
    expect((pattern as RegExp).flags).toContain("i");
    expect((findPattern("a", exact) as RegExp).flags).not.toContain("i");
    expect(findPattern("", plain)).toBeNull();
    expect(findPattern("(", regex)).toEqual({ error: "invalid" });
  });
});
