import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { photoPdf, type PhotoPage } from "./photo-pdf";

/** A red JPEG, eight pixels by four. */
const RED = Uint8Array.from(
  atob(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAEAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDHooorhPqD/9k=",
  ),
  (c) => c.charCodeAt(0),
);
const photo = (width: number, height: number): PhotoPage => ({ jpeg: RED, width, height });
const bytesOf = async (pages: PhotoPage[]) => new Uint8Array(await photoPdf(pages).arrayBuffer());

describe("photos as a PDF", () => {
  it("is a page to a photo, each the photo's own shape and no larger than Letter", async () => {
    const pdf = await PDFDocument.load(await bytesOf([photo(1650, 2200), photo(2200, 1650), photo(8, 4)]));
    expect(pdf.getPages().map((p) => p.getSize())).toEqual([
      { width: 594, height: 792 },
      { width: 792, height: 594 },
      { width: 792, height: 396 },
    ]);
  });

  it("holds each photo as it was, where its table says", async () => {
    const bytes = await bytesOf([photo(8, 4)]);
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    const at = text.indexOf(new TextDecoder("latin1").decode(RED));
    expect(text.slice(0, at).endsWith(`/Length ${RED.length}>>\nstream\n`)).toBe(true);
    const table = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1]);
    const starts = [...text.slice(table).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(starts.map((start) => text.slice(start, start + 7))).toEqual(["1 0 obj", "2 0 obj", "3 0 obj", "4 0 obj", "5 0 obj"]);
  });

  it("is the same file for the same photos, and another when one changes", async () => {
    const first = await bytesOf([photo(8, 4), photo(4, 8)]);
    expect(await bytesOf([photo(8, 4), photo(4, 8)])).toEqual(first);
    expect(await bytesOf([photo(4, 8), photo(8, 4)])).not.toEqual(first);
  });
});
