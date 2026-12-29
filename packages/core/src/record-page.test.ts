import { describe, expect, it } from "vitest";
import { RecordSpan, recordSpanLabel } from "./answer";
import { citedReading, isCitablePage, typedMark, type CitablePageQuality } from "./record-page";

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
