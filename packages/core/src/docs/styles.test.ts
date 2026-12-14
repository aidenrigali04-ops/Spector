import { describe, expect, it } from "vitest";
import { FONTS, PALETTE } from "./fonts";
import { STYLE_SIZES } from "./format";
import {
  MAX_STYLE_SIZE,
  MIN_STYLE_SIZE,
  SPECTOR_STYLES,
  STYLE_COLORS,
  STYLE_FONTS,
  STYLE_IDS,
  parseStyles,
  sameStyles,
  styleToMatch,
  type DocStyle,
} from "./styles";

/*
 * Paragraph styles (Task 15): each document carries the font, size, bold, italic and colour of Normal
 * text, Title, Subtitle and Heading 1 to 3. Spector's own are today's look; whatever is stored is read
 * field by field, each bad one falling back alone to Spector's.
 */

describe("the styles", () => {
  it("are Normal text, Title, Subtitle and Heading 1 to 3, in the menus' order", () => {
    expect(STYLE_IDS).toEqual(["normal", "title", "subtitle", "heading1", "heading2", "heading3"]);
  });

  it("are today's look as Spector's: the page's serif, Google Docs' sizes, headings bold, Subtitle in the page's muted ink", () => {
    expect(SPECTOR_STYLES).toEqual({
      normal: { font: null, size: 12, bold: false, italic: false, color: null },
      title: { font: null, size: 26, bold: false, italic: false, color: null },
      // No colour of its own: the page draws it in its muted ink, which suits light and dark paper.
      subtitle: { font: null, size: 15, bold: false, italic: false, color: null },
      heading1: { font: null, size: 20, bold: true, italic: false, color: null },
      heading2: { font: null, size: 16, bold: true, italic: false, color: null },
      heading3: { font: null, size: 14, bold: true, italic: false, color: null },
    });
    for (const id of STYLE_IDS) expect(SPECTOR_STYLES[id].size).toBe(STYLE_SIZES[id]);
    expect(Object.isFrozen(SPECTOR_STYLES)).toBe(true);
    expect(Object.isFrozen(SPECTOR_STYLES.heading1)).toBe(true);
  });

  it("hold only the toolbar's fonts and palette's colours, and sizes from 6 to 96 pt", () => {
    expect(STYLE_FONTS).toEqual(FONTS.flatMap((f) => (f.value ? [f.value] : [])));
    expect(STYLE_COLORS).toEqual(PALETTE.flat().map((s) => s.hex));
    expect([MIN_STYLE_SIZE, MAX_STYLE_SIZE]).toEqual([6, 96]);
    // Spector's own are held by those rules.
    expect(parseStyles(SPECTOR_STYLES)).toEqual(SPECTOR_STYLES);
  });
});

describe("parseStyles", () => {
  const heading: DocStyle = {
    font: "Georgia",
    size: 24,
    bold: true,
    italic: true,
    color: "#1155cc",
  };

  it("reads stored styles as they are", () => {
    const stored = { ...SPECTOR_STYLES, heading1: heading };
    expect(parseStyles(stored)).toEqual(stored);
    expect(parseStyles(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
  });

  it("is Spector's for anything that isn't styles", () => {
    for (const value of [null, undefined, "styles", 12, [], true])
      expect(parseStyles(value)).toEqual(SPECTOR_STYLES);
  });

  it("falls back to Spector's for a missing style, one style at a time", () => {
    expect(parseStyles({ heading1: heading })).toEqual({ ...SPECTOR_STYLES, heading1: heading });
    expect(parseStyles({ ...SPECTOR_STYLES, title: "big" })).toEqual(SPECTOR_STYLES);
  });

  it("falls back to Spector's for each bad field alone", () => {
    const bad = {
      ...SPECTOR_STYLES,
      heading1: { font: "Comic Sans MS", size: 24, bold: "yes", italic: true, color: "#1155cc" },
      heading2: { font: "Arial", size: 200, bold: false, italic: 1, color: "red" },
      heading3: { font: 4, size: "14", bold: true, italic: false, color: "#ABCDEF" },
    };
    expect(parseStyles(bad)).toEqual({
      ...SPECTOR_STYLES,
      heading1: { font: null, size: 24, bold: true, italic: true, color: "#1155cc" },
      heading2: { font: "Arial", size: 16, bold: false, italic: false, color: null },
      heading3: { font: null, size: 14, bold: true, italic: false, color: null },
    });
  });

  it("keeps sizes from 6 to 96 pt, to the half point", () => {
    const size = (value: unknown) =>
      parseStyles({ normal: { ...SPECTOR_STYLES.normal, size: value } }).normal.size;
    expect(size(6)).toBe(6);
    expect(size(96)).toBe(96);
    expect(size(10.5)).toBe(10.5);
    expect(size(10.26)).toBe(10.5);
    expect(size(5.9)).toBe(12);
    expect(size(96.5)).toBe(12);
    expect(size(Number.NaN)).toBe(12);
    expect(size(Number.POSITIVE_INFINITY)).toBe(12);
  });

  it("reads a palette colour in any case, and keeps it lower case", () => {
    const color = (value: unknown) =>
      parseStyles({ normal: { ...SPECTOR_STYLES.normal, color: value } }).normal.color;
    expect(color("#CC0000")).toBe("#cc0000");
    expect(color(null)).toBeNull();
    // Not in the palette.
    expect(color("#123456")).toBeNull();
    expect(color("rgb(204, 0, 0)")).toBeNull();
  });

  it("keeps no field it doesn't know", () => {
    const parsed = parseStyles({
      ...SPECTOR_STYLES,
      extra: { size: 3 },
      normal: { ...SPECTOR_STYLES.normal, underline: true },
    });
    expect(Object.keys(parsed)).toEqual([...STYLE_IDS]);
    expect(Object.keys(parsed.normal)).toEqual(["font", "size", "bold", "italic", "color"]);
  });

  it("gives a copy that can be changed without changing Spector's", () => {
    const parsed = parseStyles(null);
    parsed.normal.size = 30;
    expect(SPECTOR_STYLES.normal.size).toBe(12);
  });
});

describe("sameStyles", () => {
  it("compares every field of every style", () => {
    expect(sameStyles(SPECTOR_STYLES, parseStyles(null))).toBe(true);
    const changed = parseStyles(null);
    changed.heading3.italic = true;
    expect(sameStyles(SPECTOR_STYLES, changed)).toBe(false);
  });
});

describe("styleToMatch", () => {
  const base = SPECTOR_STYLES.heading1;

  it("takes the font, size, bold, italic and colour set on the text", () => {
    expect(
      styleToMatch(base, { font: "Arial", size: 28, bold: true, italic: true, color: "#CC0000" }),
    ).toEqual({ font: "Arial", size: 28, bold: true, italic: true, color: "#cc0000" });
  });

  it("keeps the style's own value where the text sets nothing", () => {
    expect(styleToMatch(base, {})).toEqual(base);
    expect(styleToMatch(base, { size: 22 })).toEqual({ ...base, size: 22 });
    // Bold and italic are marks: text without them can't say "not bold".
    expect(styleToMatch(base, { bold: false, italic: false })).toEqual(base);
    expect(styleToMatch(SPECTOR_STYLES.normal, { italic: true })).toEqual({
      ...SPECTOR_STYLES.normal,
      italic: true,
    });
  });

  it("keeps the style's own value for what a style can't hold", () => {
    expect(styleToMatch(base, { font: "Calibri", size: 200, color: "rgb(1, 2, 3)" })).toEqual(base);
    expect(styleToMatch(base, { size: 10.26 })).toEqual({ ...base, size: 10.5 });
  });
});
