import { describe, expect, it } from "vitest";
import {
  MAX_INDENT,
  NO_INDENTS,
  applyIndentPatch,
  fitIndents,
  indentInches,
  markerPosition,
  markerRange,
  moveMarker,
  nextIndentStop,
  upgradeLegacyIndents,
  type Indents,
} from "./indent";

const LETTER = 6.5; // Letter's text width with 1-inch margins.
const A4 = 6.27;
const ind = (left: number, firstLine = 0, right = 0): Indents => ({ left, firstLine, right });

describe("indentInches", () => {
  it("reads a stored indent to the nearest eighth of an inch", () => {
    expect(indentInches(1.5)).toBe(1.5);
    expect(indentInches(1.3)).toBe(1.25);
    expect(indentInches("0.75")).toBe(0.75);
    expect(indentInches(-0.5)).toBe(0);
    expect(indentInches(-0.5, true)).toBe(-0.5);
    for (const v of [null, undefined, "wide", Number.NaN, Number.POSITIVE_INFINITY, {}])
      expect(indentInches(v)).toBe(0);
  });
});

describe("Increase and Decrease indent", () => {
  it("go to the next and previous half-inch stop, as Google Docs", () => {
    expect(nextIndentStop(ind(0), 1, LETTER).left).toBe(0.5);
    expect(nextIndentStop(ind(1.375), 1, LETTER).left).toBe(1.5);
    expect(nextIndentStop(ind(1.5), 1, LETTER).left).toBe(2);
    expect(nextIndentStop(ind(1.375), -1, LETTER).left).toBe(1);
    expect(nextIndentStop(ind(1.5), -1, LETTER).left).toBe(1);
    expect(nextIndentStop(ind(0.25), -1, LETTER).left).toBe(0);
    expect(nextIndentStop(ind(0), -1, LETTER)).toEqual(ind(0));
  });

  it("stop at six inches, and where the line would be under half an inch", () => {
    expect(MAX_INDENT).toBe(6);
    expect(nextIndentStop(ind(5.5), 1, LETTER).left).toBe(6);
    expect(nextIndentStop(ind(6), 1, LETTER).left).toBe(6);
    // A4's text is 6.27 inches: 6 would leave 0.27.
    expect(nextIndentStop(ind(5.5), 1, A4).left).toBe(5.5);
    // A right indent takes room too.
    expect(nextIndentStop(ind(4, 0, 2), 1, LETTER).left).toBe(4);
  });

  it("move the whole paragraph: the first line keeps its place beside the left indent", () => {
    expect(nextIndentStop(ind(1, 0.5), 1, LETTER)).toEqual(ind(1.5, 0.5));
    // A hanging first line never goes past the margin.
    expect(nextIndentStop(ind(1, -1), -1, LETTER)).toEqual(ind(0.5, -0.5));
  });
});

describe("the ruler's markers", () => {
  it("sit at their place from the left margin", () => {
    const at = ind(1, 0.5, 0.25);
    expect(markerPosition(at, "left", LETTER)).toBe(1);
    expect(markerPosition(at, "firstLine", LETTER)).toBe(1.5);
    expect(markerPosition(at, "right", LETTER)).toBe(6.25);
  });

  it("move within the margins, leaving at least half an inch of line", () => {
    expect(markerRange(NO_INDENTS, "left", LETTER)).toEqual({ min: 0, max: 6 });
    expect(markerRange(NO_INDENTS, "firstLine", LETTER)).toEqual({ min: 0, max: 6 });
    expect(markerRange(NO_INDENTS, "right", LETTER)).toEqual({ min: 0.5, max: 6.5 });
    // A hanging first line holds the left indent off the margin; a first line further in holds it back.
    expect(markerRange(ind(1, -1), "left", LETTER)).toEqual({ min: 1, max: 6 });
    expect(markerRange(ind(1, 1), "left", LETTER)).toEqual({ min: 0, max: 5 });
    expect(markerRange(ind(1, 1), "right", LETTER)).toEqual({ min: 2.5, max: 6.5 });
    // A4: the right marker's place is off the eighth-inch grid, its indent is on it.
    expect(markerRange(NO_INDENTS, "left", A4)).toEqual({ min: 0, max: 5.75 });
    expect(markerRange(NO_INDENTS, "right", A4).max).toBeCloseTo(6.27, 5);
  });

  it("snap to eighths of an inch and stay in range", () => {
    expect(moveMarker(NO_INDENTS, "left", 1.06, LETTER)).toEqual(ind(1));
    expect(moveMarker(NO_INDENTS, "left", 1.07, LETTER)).toEqual(ind(1.125));
    expect(moveMarker(NO_INDENTS, "left", -2, LETTER)).toEqual(ind(0));
    expect(moveMarker(NO_INDENTS, "left", 9, LETTER)).toEqual(ind(6));
    // The left indent takes the first line with it, as in Google Docs.
    expect(moveMarker(ind(0, 0.5), "left", 1, LETTER)).toEqual(ind(1, 0.5));
    // The first line on its own: a hanging indent when it's left of the left indent.
    expect(moveMarker(ind(1), "firstLine", 0, LETTER)).toEqual(ind(1, -1));
    expect(moveMarker(ind(1), "firstLine", 1.5, LETTER)).toEqual(ind(1, 0.5));
    // The right indent is measured from the right margin.
    expect(moveMarker(NO_INDENTS, "right", 5.5, LETTER)).toEqual(ind(0, 0, 1));
    expect(moveMarker(NO_INDENTS, "right", 0, LETTER)).toEqual(ind(0, 0, 6));
    expect(moveMarker(NO_INDENTS, "right", A4 - 0.125, A4)).toEqual(ind(0, 0, 0.125));
  });
});

describe("applying a move to every paragraph in the selection", () => {
  it("sets what was moved, and keeps each paragraph's own first line and right indent", () => {
    expect(applyIndentPatch(ind(0, 0.5, 1), { left: 2 }, LETTER)).toEqual(ind(2, 0.5, 1));
    expect(applyIndentPatch(ind(2, 0, 0), { firstLine: 1 }, LETTER)).toEqual(ind(2, -1, 0));
    expect(applyIndentPatch(ind(1, 0.5, 0), { right: 0.75 }, LETTER)).toEqual(ind(1, 0.5, 0.75));
  });

  it("never puts a first line left of the margin, or leaves under half an inch of line", () => {
    // A hanging line one inch out, its left indent moved to half an inch: the line stops at the margin.
    expect(applyIndentPatch(ind(1, -1), { left: 0.5 }, LETTER)).toEqual(ind(0.5, -0.5));
    // Moving the left indent past another paragraph's right indent takes that right indent in.
    expect(applyIndentPatch(ind(0, 0, 2), { left: 5 }, LETTER)).toEqual(ind(5, 0, 1));
    // Moving the right indent past another paragraph's left indent takes that left indent back.
    expect(applyIndentPatch(ind(5, 0, 0), { right: 2 }, LETTER)).toEqual(ind(4, 0, 2));
  });
});

describe("fitIndents", () => {
  it("brings indents set for a wider page inside a narrower one", () => {
    // Letter's 6-inch indent on a page with an inch of text: the line keeps half an inch.
    expect(fitIndents(ind(6), 1)).toEqual(ind(0.5));
    expect(fitIndents(ind(0, 0, 6), 1, "right")).toEqual(ind(0, 0, 0.5));
    expect(fitIndents(ind(1, 0.5, 1), LETTER)).toEqual(ind(1, 0.5, 1));
  });
});

describe("upgradeLegacyIndents", () => {
  it("turns the first editor's half-inch steps into inches, and drops the old attribute", () => {
    const old = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { indent: 2, textAlign: null },
          content: [{ type: "text", text: "Two steps." }],
        },
        { type: "heading", attrs: { level: 2, indent: 0 } },
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [{ type: "paragraph", attrs: { indent: 0 } }] }],
        },
      ],
    };
    expect(upgradeLegacyIndents(old)).toEqual({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { indentLeft: 1, textAlign: null },
          content: [{ type: "text", text: "Two steps." }],
        },
        { type: "heading", attrs: { level: 2 } },
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [{ type: "paragraph", attrs: {} }] }],
        },
      ],
    });
    // The original is left as it was.
    expect(old.content[0]!.attrs).toEqual({ indent: 2, textAlign: null });
  });

  it("keeps a document with nothing to upgrade as it is", () => {
    const now = {
      type: "doc",
      content: [
        { type: "paragraph", attrs: { indentLeft: 1.5, indentFirstLine: -0.5, indentRight: 0 } },
      ],
    };
    expect(upgradeLegacyIndents(now)).toBe(now);
  });

  it("never lets an old step count past six inches", () => {
    const old = { type: "doc", content: [{ type: "paragraph", attrs: { indent: 40 } }] };
    expect(upgradeLegacyIndents(old).content![0]!.attrs).toEqual({ indentLeft: 6 });
  });
});
