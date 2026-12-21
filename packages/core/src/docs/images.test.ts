import { describe, expect, it } from "vitest";
import {
  addedSince,
  altTextOf,
  fitImage,
  heightFor,
  IMAGE,
  imageTypeOf,
  imageWidthOf,
  inchesOf,
  isImageType,
  MAX_ALT_TEXT,
  pixelsOf,
} from "./index";

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);

describe("images", () => {
  it("tells a file's kind by its first bytes, never its name", () => {
    expect(imageTypeOf(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(imageTypeOf(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(imageTypeOf(bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61))).toBe("image/gif");
    expect(imageTypeOf(bytes(0x47, 0x49, 0x46, 0x38, 0x37, 0x61))).toBe("image/gif");
    expect(
      imageTypeOf(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50)),
    ).toBe("image/webp");
    // A WAV is RIFF too; an SVG is text; a PDF; nothing at all.
    expect(imageTypeOf(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45))).toBeNull();
    expect(imageTypeOf(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(imageTypeOf(new TextEncoder().encode("%PDF-1.7"))).toBeNull();
    expect(imageTypeOf(new Uint8Array())).toBeNull();
  });

  it("takes only the four kinds", () => {
    expect(["image/png", "image/jpeg", "image/gif", "image/webp"].every(isImageType)).toBe(true);
    expect(isImageType("image/svg+xml")).toBe(false);
    expect(isImageType(undefined)).toBe(false);
  });

  it("keeps a width whole and within limits, and anything else as the image's own", () => {
    expect(imageWidthOf(320.4)).toBe(320);
    expect(imageWidthOf("480")).toBe(480);
    expect(imageWidthOf(3)).toBe(16);
    expect(imageWidthOf(99999)).toBe(2000);
    for (const v of [null, undefined, "", "wide", 0, -5, Number.NaN, Infinity]) {
      expect(imageWidthOf(v)).toBeNull();
    }
  });

  it("keeps alt text to one trimmed line", () => {
    expect(altTextOf("  Signature\n page  ")).toBe("Signature page");
    expect(altTextOf("x".repeat(MAX_ALT_TEXT + 5))).toHaveLength(MAX_ALT_TEXT);
    expect(altTextOf(7)).toBe("");
  });

  it("follows the width with the height", () => {
    expect(heightFor(300, { width: 600, height: 400 })).toBe(200);
    expect(heightFor(300, { width: 0, height: 0 })).toBe(300);
  });

  it("fits a new image to the page's text, never larger than it is", () => {
    expect(fitImage({ width: 300, height: 200 }, { width: 624, height: 864 })).toEqual({ width: 300, height: 200 });
    expect(fitImage({ width: 1248, height: 600 }, { width: 624, height: 864 })).toEqual({ width: 624, height: 300 });
    expect(fitImage({ width: 500, height: 2000 }, { width: 624, height: 864 })).toEqual({ width: 216, height: 864 });
    expect(fitImage({ width: 4, height: 4 }, { width: 624, height: 864 })).toEqual({ width: 16, height: 16 });
  });

  it("reads and writes the Size dialog's inches", () => {
    expect(inchesOf(624)).toBe(6.5);
    expect(inchesOf(100)).toBe(1.04);
    expect(pixelsOf("6.5")).toBe(624);
    expect(pixelsOf(' 2 in ')).toBe(192);
    expect(pixelsOf('3"')).toBe(288);
    expect(pixelsOf("0")).toBeNull();
    expect(pixelsOf("wide")).toBeNull();
    expect(pixelsOf("")).toBeNull();
  });

  it("are what schema 4 brought", () => {
    const doc = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: IMAGE, attrs: { imageId: "x" } }] }],
    };
    expect(addedSince(3, doc)).toEqual(["images"]);
    expect(addedSince(4, doc)).toEqual([]);
  });
});
