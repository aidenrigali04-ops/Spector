import { describe, expect, it } from "vitest";
import {
  FONT_SIZES,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  STYLE_SIZES,
  ZOOM_LEVELS,
  fitZoom,
  parseFontSize,
  parseZoom,
  stepFontSize,
  zoomLabel,
} from "./format";

describe("font sizes", () => {
  it("offers Google Docs' list, 8 to 96", () => {
    expect(FONT_SIZES).toEqual([8, 9, 10, 11, 12, 14, 18, 24, 30, 36, 48, 60, 72, 96]);
    expect([MIN_FONT_SIZE, MAX_FONT_SIZE]).toEqual([8, 96]);
  });

  it("reads what's typed in the box", () => {
    expect(parseFontSize("14")).toBe(14);
    expect(parseFontSize(" 14pt ")).toBe(14);
    expect(parseFontSize("10.5")).toBe(10.5);
    // Halves are as fine as it goes.
    expect(parseFontSize("10.26")).toBe(10.5);
    expect(parseFontSize("3")).toBe(8);
    expect(parseFontSize("400")).toBe(96);
    expect(parseFontSize("")).toBeNull();
    expect(parseFontSize("big")).toBeNull();
    expect(parseFontSize("-4")).toBeNull();
    expect(parseFontSize("1e3")).toBeNull();
  });

  it("steps by one point with − and +, staying in range", () => {
    expect(stepFontSize(12, 1)).toBe(13);
    expect(stepFontSize(12, -1)).toBe(11);
    expect(stepFontSize(10.5, 1)).toBe(11.5);
    expect(stepFontSize(96, 1)).toBe(96);
    expect(stepFontSize(8, -1)).toBe(8);
  });

  it("knows each paragraph style's size, as Google Docs sets them (Normal text is 12 here)", () => {
    expect(STYLE_SIZES).toEqual({
      normal: 12,
      title: 26,
      subtitle: 15,
      heading1: 20,
      heading2: 16,
      heading3: 14,
    });
  });
});

describe("zoom", () => {
  it("offers Google Docs' levels and Fit", () => {
    expect(ZOOM_LEVELS).toEqual([50, 75, 90, 100, 125, 150, 200]);
    expect(zoomLabel(90)).toBe("90%");
    expect(zoomLabel("fit")).toBe("Fit");
  });

  it("reads a remembered zoom, falling back to 100%", () => {
    expect(parseZoom("75")).toBe(75);
    expect(parseZoom("fit")).toBe("fit");
    expect(parseZoom(null)).toBe(100);
    expect(parseZoom("80")).toBe(100);
    expect(parseZoom("lots")).toBe(100);
  });

  it("fits the page's width to the room there is, within 50% and 200%", () => {
    expect(fitZoom(816 + 64, 816, 64)).toBe(1);
    expect(fitZoom(1696, 816, 64)).toBe(2);
    expect(fitZoom(5000, 816, 64)).toBe(2);
    expect(fitZoom(300, 816, 64)).toBe(0.5);
    expect(fitZoom(0, 816, 64)).toBe(1);
  });
});
