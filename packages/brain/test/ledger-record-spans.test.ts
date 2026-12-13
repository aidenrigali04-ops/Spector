import { passageHref, Passage } from "@spector/core";
import { describe, expect, it } from "vitest";
import { recordExcerpts, recordPassage } from "../src/conversation/records";
import { EvidenceLedger, quoteSpan } from "../src/ledger";

/** Record passages in the Evidence Ledger (track D slice 2): their text, with where it sits on the record's page. */

const PAGE = "Emergency department note 03/03/2026.\nChief complaint:   lumbar strain after a rear-end collision.\nPlan: physical therapy.";
const page = { matterId: "m1", fileId: "f1", fileName: "ER records.pdf", pageNo: 4, quality: "ok" as const, text: PAGE };

describe("record passages in the ledger", () => {
  it("holds an excerpt with its page span, and opens at it", () => {
    const [excerpt] = recordExcerpts([page], "collision");
    const passage = new EvidenceLedger().add(recordPassage(excerpt!));
    expect(passage).toMatchObject({ sourceKind: "record", sourceLabel: "ER records.pdf, p. 4", page: 4, span: { fileId: "f1", page: 4, start: 0, end: PAGE.length } });
    expect(passageHref(passage)).toBe(`/matters/m1/records/f1?p=4&s=0-${PAGE.length}#passage`);
    expect(passageHref({ url: "https://example.com/op" })).toBe("https://example.com/op");
    expect(passageHref({})).toBeNull();
  });

  it("places a quote on the page from a passage that starts part-way down it", () => {
    const offset = 500;
    const passage = recordPassage({ ref: "r1", matterId: "m1", fileId: "f1", fileName: "ER records.pdf", page: 4, quality: "ok", text: PAGE, offset });
    const found = quoteSpan(passage, "Chief complaint: lumbar strain after a rear-end collision.");
    expect(found?.text).toBe("Chief complaint:   lumbar strain after a rear-end collision.");
    const at = PAGE.indexOf("Chief");
    expect(found?.span).toEqual({ matterId: "m1", fileId: "f1", page: 4, start: offset + at, end: offset + at + found!.text.length });
    expect(quoteSpan(passage, "lumbar sprain after a collision")).toBeNull();
    expect(quoteSpan({ ...passage, sourceKind: "opinion", span: undefined }, "Chief complaint")).toBeNull();
  });

  it("refuses a span that doesn't cover exactly its text, sits on another page, or isn't a record's", () => {
    const good = recordPassage({ ref: "r1", matterId: "m1", fileId: "f1", fileName: "x.pdf", page: 2, quality: "ok", text: "four words of text", offset: 10 });
    expect(Passage.safeParse(good).success).toBe(true);
    expect(Passage.safeParse({ ...good, span: { ...good.span!, end: good.span!.end + 1 } }).success).toBe(false);
    expect(Passage.safeParse({ ...good, page: 3 }).success).toBe(false);
    expect(Passage.safeParse({ ...good, sourceKind: "opinion" }).success).toBe(false);
    expect(() => new EvidenceLedger([{ ...good, span: { ...good.span!, start: 0 } }])).toThrow();
  });
});
