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

  it("places a quote whose word a line breaks in two, in the page's own characters", () => {
    const text = "Stopped the medica\u00adtion on claim CLM\u00ad00123.";
    const passage = recordPassage({ ref: "r1", matterId: "m1", fileId: "f1", fileName: "ER records.pdf", page: 4, quality: "ok", text, offset: 10 });
    expect(quoteSpan(passage, "Stopped the medication on claim CLM-00123")).toMatchObject({ text: text.slice(0, -1), span: { start: 10, end: 9 + text.length }, places: 1 });
    expect(quoteSpan(passage, "claim CLM00123")).toBeNull();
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

describe("grounding with a malformed excerpt", () => {
  it("drops that excerpt's quotes instead of failing the answer", async () => {
    const { enforceGrounding } = await import("../src/conversation/grounding");
    const { emptyConversationContext } = await import("../src/conversation/contracts");
    const bad = { ref: "r1", matterId: "", fileId: "f1", fileName: "x.pdf", page: 4, quality: "ok" as const, text: PAGE, offset: 0 };
    const answer = {
      bottomLine: "b",
      why: [{ point: "p", source: { kind: "record" as const, recordRef: "r1", quote: "lumbar strain after a rear-end collision", span: null } }],
      missing: [],
      nextStep: "n",
      notInRecord: false,
    };
    const out = enforceGrounding(answer, { ...emptyConversationContext(), records: [bad] });
    expect(out.answer.why[0]!.source).toEqual({ kind: "none" });
    expect(out.outside).toBe(1);
  });
});
