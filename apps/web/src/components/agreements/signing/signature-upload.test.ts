import { describe, expect, it } from "vitest";
import { clearPaper, fitScale, inkBounds, paperLevel } from "./signature-upload";

/*
 * An uploaded signature, made ready to sign with (Agreements, slice 14): the paper taken out, the ink kept with a
 * smooth edge, cropped to where the ink is. The canvas work is the browser's; these are the parts that decide.
 */

/** RGBA pixels, each given as [lightness, alpha]. */
const pixels = (...ps: [number, number][]) => new Uint8ClampedArray(ps.flatMap(([l, a]) => [l, l, l, a]));
const alphas = (d: Uint8ClampedArray) => [...d].filter((_, i) => i % 4 === 3);

describe("an uploaded signature", () => {
  it("loses its paper, keeps its ink, and fades the edge of a stroke between them", () => {
    const d = pixels([255, 255], [230, 255], [215, 255], [178, 255], [140, 255], [20, 255], [20, 128]);
    clearPaper(d);
    expect(alphas(d)).toEqual([0, 0, 0, 126, 255, 255, 128]);
  });

  it("reads coloured ink by how dark it is: blue ink stays, a pale yellow page goes", () => {
    const d = new Uint8ClampedArray([20, 40, 160, 255, 250, 240, 200, 255]);
    clearPaper(d);
    expect(alphas(d)).toEqual([255, 0]);
  });

  it("reads how light the paper is from the picture, so a grey phone photo loses its paper as a scan does", () => {
    // Nine in ten pixels a grey page (192), the rest ink (40): the cut sits just under the page.
    const photo = pixels(...Array.from({ length: 90 }, (): [number, number] => [192, 255]), ...Array.from({ length: 10 }, (): [number, number] => [40, 255]));
    expect(paperLevel(photo)).toBe(177);
    clearPaper(photo, paperLevel(photo));
    expect(new Set(alphas(photo))).toEqual(new Set([0, 255]));
    // A white scan cuts at most at 235; a dark page no lower than 110; nothing to read keeps the usual 215.
    expect(paperLevel(pixels(...Array.from({ length: 20 }, (): [number, number] => [255, 255])))).toBe(235);
    expect(paperLevel(pixels(...Array.from({ length: 20 }, (): [number, number] => [60, 255])))).toBe(110);
    expect(paperLevel(pixels([255, 0], [0, 0]))).toBe(215);
  });

  it("finds the box the ink is in, ignoring what's all but clear, and nothing when there's no ink", () => {
    // 4 × 3: ink at (1,0) and (2,2); a faint speck at (3,1).
    const d = new Uint8ClampedArray(4 * 3 * 4);
    const ink = (x: number, y: number, a: number) => (d[(y * 4 + x) * 4 + 3] = a);
    ink(1, 0, 255);
    ink(2, 2, 200);
    ink(3, 1, 10);
    expect(inkBounds(d, 4, 3)).toEqual({ x: 1, y: 0, w: 2, h: 3 });
    expect(inkBounds(new Uint8ClampedArray(16), 2, 2)).toBeNull();
  });

  it("is made smaller to fit, never larger", () => {
    expect(fitScale(1800, 600, 900, 300)).toBe(0.5);
    expect(fitScale(600, 900, 900, 300)).toBeCloseTo(1 / 3);
    expect(fitScale(300, 100, 900, 300)).toBe(1);
  });
});
