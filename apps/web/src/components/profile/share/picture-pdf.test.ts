import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { picturePdf, sheetPages, shopPages } from "./picture-pdf";

const picture = (fill: number) => ({ width: 4, height: 2, rgb: new Uint8Array(24).fill(fill) });
const words = (pdf: Uint8Array) => Buffer.from(pdf).toString("latin1");

describe("a PDF of pictures", () => {
  it("says where each of its objects starts", async () => {
    const pdf = words(await picturePdf([picture(1), picture(2)], shopPages()));
    const table = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(pdf)![1]);
    const [, count, rows] = /^xref\n0 (\d+)\n0000000000 65535 f \n([\s\S]*?)trailer/.exec(pdf.slice(table))!;
    const starts = rows!.match(/[\s\S]{20}/g)!.map((r) => Number(r.slice(0, 10)));
    expect(starts).toHaveLength(Number(count) - 1);
    starts.forEach((at, i) => expect(pdf.slice(at)).toMatch(new RegExp(`^${i + 1} 0 obj\n`)));
  });

  it("holds the pictures as they were", async () => {
    const pdf = await picturePdf([picture(7), picture(9)], shopPages());
    const streams = [...words(pdf).matchAll(/\/Subtype \/Image .*?\/Length (\d+) >>\nstream\n/g)];
    const back = streams.map((m) => inflateSync(pdf.subarray(m.index + m[0].length, m.index + m[0].length + Number(m[1]))));
    expect(back.map((b) => [b.length, b[0], b.at(-1)])).toEqual([[24, 7, 7], [24, 9, 9]]);
  });

  it("tells a print shop where to cut", async () => {
    const pdf = words(await picturePdf([picture(1), picture(2)], shopPages()));
    // 3.75 by 2.25 inches, cut an eighth of an inch in on every side.
    expect(pdf.match(/\/MediaBox \[0 0 270 162\] \/BleedBox \[0 0 270 162\] \/TrimBox \[9 9 261 153\]/g)).toHaveLength(2);
  });

  it("sets ten cards edge to edge on a letter sheet, fronts and backs in the same places", () => {
    const [front, back] = sheetPages();
    expect(front).toMatchObject({ width: 612, height: 792 });
    const cut = front!.put.map((p) => [p.at.x + 9, p.at.y + 9]);
    expect(cut).toEqual([36, 180, 324, 468, 612].flatMap((y) => [[54, y], [306, y]]));
    expect(back!.put.map((p) => p.at)).toEqual(front!.put.map((p) => p.at));
    // As far from the left edge as from the right, so turning the sheet over puts each back behind its front.
    expect(612 - (306 + 252)).toBe(54);
  });
});
