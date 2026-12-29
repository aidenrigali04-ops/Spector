import { recordSpanHref, recordSpanLabel } from "@spector/core";
import { describe, expect, it } from "vitest";
import { recordCitationText } from "../results/chat-answer-card";
import { WORD_FILE } from "@/lib/record-files";
import { passageSpan, readingSummary, textSource } from "./record-copy";

describe("a cited span's link", () => {
  const span = { matterId: "m1", fileId: "f1", fileName: "ER records.pdf", page: 4, start: 120, end: 188 };

  it("opens the page with the passage marked, and reads back only a span inside the page", () => {
    expect(recordSpanHref(span)).toBe("/matters/m1/records/f1?p=4&s=120-188#passage");
    expect(recordSpanLabel(span)).toBe("ER records.pdf, p. 4");
    expect(passageSpan("120-188", 500)).toEqual({ start: 120, end: 188 });
    for (const bad of ["188-120", "120-120", "120-501", "x-1", "", undefined]) expect(passageSpan(bad, 500)).toBeNull();
  });

  it("copies the citation as text with its quote and a link that opens it", () => {
    expect(recordCitationText({ kind: "record", recordRef: "r1", quote: "lumbar strain", span }, "https://spector.example")).toBe(
      'ER records.pdf, p. 4: "lumbar strain" https://spector.example/matters/m1/records/f1?p=4&s=120-188#passage',
    );
    expect(recordCitationText({ kind: "record", recordRef: "r1", quote: "x", span: null }, "https://x")).toBeNull();
  });
});

describe("how a record was read", () => {
  it("says it for each kind of file", () => {
    const read = { pageCount: 12, pagesText: 9, pagesOcr: 3 };
    expect(readingSummary({ ...read, type: "application/pdf" })).toBe("12 pages · 9 from the PDF's text · 3 transcribed from the image");
    expect(readingSummary({ ...read, type: WORD_FILE })).toBe("12 pages from the Word file's text");
    expect(readingSummary({ type: "image/jpeg", pageCount: 1, pagesText: 0, pagesOcr: 1 })).toBe("1 page · 1 transcribed from the image");
    expect([textSource("layer", "application/pdf"), textSource("layer", WORD_FILE), textSource("ocr", "image/tiff"), textSource("none", "image/png")]).toEqual([
      "From the PDF's text",
      "From the Word file's text",
      "Transcribed from the page image",
      "No text",
    ]);
  });
});
