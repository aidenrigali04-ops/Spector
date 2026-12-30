import { writeFileSync } from "node:fs";
import { asRejected, DEFAULT_PAGE_SETUP, longAgreement, type DocJSON } from "@spector/core/docs";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { exportModel } from "../word/model";
import { SAMPLE } from "../word/sample";
import { PDF_FONTS, uriString, writePdf } from "./write-pdf";

const decoder = new TextDecoder("latin1");

async function pdfOf(content: DocJSON, setup = DEFAULT_PAGE_SETUP) {
  const model = exportModel({ title: "Sample", content: asRejected(content), pageSetup: setup, fonts: PDF_FONTS });
  const { bytes, leftOut } = await writePdf(model, () => undefined);
  if (process.env.SPECTOR_PDF_OUT) writeFileSync(process.env.SPECTOR_PDF_OUT, bytes);
  return { bytes, raw: decoder.decode(bytes), leftOut };
}

/** Each page's size, in points. */
const sizes = async (bytes: Uint8Array) =>
  (await PDFDocument.load(bytes)).getPages().map((page) => {
    const { width, height } = page.getSize();
    return [Math.round(width), Math.round(height)];
  });

describe("a document as a PDF", () => {
  it("is a PDF on the document's paper, a page for each page", async () => {
    const { bytes } = await pdfOf(SAMPLE);
    expect(decoder.decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(await sizes(bytes)).toEqual([
      [612, 792],
      [612, 792],
    ]);
    expect((await PDFDocument.load(bytes)).getTitle()).toBe("Sample");
  });

  it("turns the paper on its side for landscape", async () => {
    const { bytes } = await pdfOf(SAMPLE, { ...DEFAULT_PAGE_SETUP, size: "legal", orientation: "landscape" });
    for (const size of await sizes(bytes)) expect(size).toEqual([1008, 612]);
  });

  it("goes out with suggestions rejected, and marks it doesn't know skipped", async () => {
    const by = { id: "s1", by: null, name: "Dana" };
    const content: DocJSON = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Kept ", marks: [{ type: "sparkle" }] },
            { type: "text", text: "inserted ", marks: [{ type: "insertion", attrs: by }] },
            { type: "text", text: "deleted", marks: [{ type: "deletion", attrs: by }] },
          ],
        },
        { type: "paragraph", marks: [{ type: "insertion", attrs: by }], content: [{ type: "text", text: "New." }] },
      ],
    };
    const model = exportModel({ title: "S", content: asRejected(content), pageSetup: DEFAULT_PAGE_SETUP, fonts: PDF_FONTS });
    expect(model.blocks).toHaveLength(1);
    const { bytes } = await pdfOf(content);
    expect(await sizes(bytes)).toEqual([[612, 792]]);
  });

  it("writes a link's address so nothing in it can become PDF syntax", async () => {
    const href = "https://example.com/x) /S /JavaScript /JS (app.alert(1)";
    const { bytes } = await pdfOf({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Click", marks: [{ type: "link", attrs: { href } }] }] }],
    });
    // Read back as a PDF reader would: one URI action, its address whole, no script.
    const doc = await PDFDocument.load(bytes);
    const annots = doc.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray);
    const action = annots.lookup(0, PDFDict).lookup(PDFName.of("A"), PDFDict);
    expect(action.get(PDFName.of("S"))).toBe(PDFName.of("URI"));
    expect(action.get(PDFName.of("JS"))).toBeUndefined();
    expect(action.lookup(PDFName.of("URI"), PDFHexString).decodeText()).toBe(
      "https://example.com/x)%20/S%20/JavaScript%20/JS%20(app.alert(1)",
    );
    expect(uriString(href).decodeText()).toBe("https://example.com/x)%20/S%20/JavaScript%20/JS%20(app.alert(1)");
    expect(uriString("https://example.com/é\\").decodeText()).toBe("https://example.com/%C3%A9\\");
  });

  it("gives back the characters its fonts can't draw, once each, wherever they are, and not what has nothing to draw", async () => {
    const text = (t: string): DocJSON => ({ type: "paragraph", content: [{ type: "text", text: t }] });
    const plain = await pdfOf({ type: "doc", content: [text("Café Cafe\u0301 “Zoë” – €5\u200d\u00ad\u2011x")] });
    expect(plain.leftOut).toEqual({ characters: [], pictures: 0 });
    const names = await pdfOf({ type: "doc", content: [text("Dvořák and Wałęsa"), text("Dvořák again")] });
    expect(names.leftOut.characters).toEqual(["ř", "ł", "ę"]);
  });

  it("lays out a long agreement", async () => {
    const started = Date.now();
    const { bytes } = await pdfOf(longAgreement(30, 7));
    expect((await sizes(bytes)).length).toBeGreaterThan(20);
    expect(Date.now() - started).toBeLessThan(60_000);
  }, 120_000);
});
