import { describe, expect, it } from "vitest";
import { RecordSpan, recordSpanLabel } from "./answer";
import { citedReading, isCitablePage, printedMark, printedPage, shownWords, typedMark, type CitablePageQuality } from "./record-page";

const SPAN = { matterId: "m1", fileId: "f1", fileName: "Fax.pdf", page: 2, start: 0, end: 12, revision: 2 };

describe("a record page's reading", () => {
  it("has text to quote when it was read or typed in, and not otherwise", () => {
    expect(["ok", "low_confidence", "typed", "unreadable", "blank", "duplicate", "", null, undefined].filter(isCitablePage)).toEqual(["ok", "low_confidence", "typed"]);
  });

  it("is cited with a quality that every version of the app knows, and a mark when a person typed it", () => {
    expect(citedReading("ok")).toEqual({ quality: "ok" });
    expect(citedReading("low_confidence")).toEqual({ quality: "low_confidence" });
    expect(citedReading("typed")).toEqual({ quality: "low_confidence", typed: true });
    // What a browser tab opened before there were typed pages accepts: it would lose the whole answer over any other.
    for (const q of ["ok", "low_confidence", "typed"] satisfies CitablePageQuality[]) expect(["ok", "low_confidence"]).toContain(citedReading(q).quality);
  });

  it("is on a span as a mark, and a span saved before there was one still reads", () => {
    expect(RecordSpan.parse({ ...SPAN, ...citedReading("typed") })).toEqual({ ...SPAN, quality: "low_confidence", typed: true });
    expect(RecordSpan.parse({ ...SPAN, quality: "ok" })).toEqual({ ...SPAN, quality: "ok" });
    const { revision: _r, ...oldest } = SPAN;
    expect(RecordSpan.parse(oldest)).toEqual(oldest);
    expect(RecordSpan.safeParse({ ...SPAN, quality: "typed" }).success).toBe(false);
  });

  it("follows the page wherever it's named", () => {
    expect(recordSpanLabel({ fileName: "Fax.pdf", page: 2, typed: true })).toBe("Fax.pdf, p. 2, typed by a person");
    expect(recordSpanLabel({ fileName: "Fax.pdf", page: 2 })).toBe("Fax.pdf, p. 2");
    expect(typedMark(false)).toBe("");
  });
});

describe("the number printed on a page", () => {
  it("is digits, or capitals and digits, and nothing else a file may say", () => {
    for (const yes of ["1", "0012", "SMITH 000123", "SMITH-000123", "SMITH_000123", "ABC0001", "A.B&C 00012345"]) expect(printedPage(yes), yes).toBe(yes);
    for (const no of ["", "12345", "smith 0001", "Page 4", "12 ", " 12", "12\n", "SMITH 000123\n", "\u202e12", "SMITH\u00a0000123", "=1", "12.5", "xii", `A${"1".repeat(41)}`, "١٢", null, undefined]) expect(printedPage(no), String(no)).toBeNull();
  });

  it("follows the file's page, says what kind it is, and says nothing twice", () => {
    expect(recordSpanLabel({ fileName: "Notes.pdf", page: 4, printedPage: "12" })).toBe("Notes.pdf, p. 4 (printed p. 12)");
    expect(recordSpanLabel({ fileName: "Notes.pdf", page: 4, printedPage: "SMITH 000123", typed: true })).toBe("Notes.pdf, p. 4 (printed SMITH 000123), typed by a person");
    for (const none of ["4", "04", null, undefined, "", "p. 9"]) expect(printedMark(4, none)).toBe("");
  });

  it("is on a span when it's known, and one saved without it still reads", () => {
    expect(RecordSpan.parse({ ...SPAN, quality: "ok", printedPage: "12" })).toEqual({ ...SPAN, quality: "ok", printedPage: "12" });
    expect(RecordSpan.parse({ ...SPAN, quality: "ok" })).not.toHaveProperty("printedPage");
  });
});

describe("a page's words as they're shown", () => {
  it("have the hyphen that a line's end hid beside a digit, at the same length, and keep the one between letters", () => {
    expect(shownWords("CLM\u00ad00123, 2019\u00ad2020, the de\u00adfendant")).toBe("CLM-00123, 2019-2020, the de\u00adfendant");
    expect(shownWords("1\u00ad\u00ad2")).toHaveLength(4);
  });
});
