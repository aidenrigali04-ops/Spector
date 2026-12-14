import { describe, expect, it } from "vitest";
import { drawRecord, evaluateRecordPagesGates, loadRecordPagesCases, type PageOutcome } from "./records";

describe("record page-quality cases", () => {
  it("every case loads, reviewed by construction, and draws a PDF with one page per labelled page", () => {
    const { cases, errors } = loadRecordPagesCases();
    expect(errors).toEqual([]);
    expect(cases.length).toBeGreaterThan(0);
    for (const c of cases) {
      expect(c.reviewer).toBe("construction-verified:constructed-pdf-pages");
      const pdf = drawRecord(c).toString("latin1");
      expect(pdf.startsWith("%PDF-1.4")).toBe(true);
      expect(pdf).toContain(`/Count ${c.pages.length}`);
    }
  });
});

describe("evaluateRecordPagesGates", () => {
  const page = (pageId: string, expected: PageOutcome["expected"], quality: string, extra: Partial<NonNullable<PageOutcome["actual"]>> = {}): PageOutcome => ({
    pageId,
    counted: true,
    expected,
    actual: { quality, rotation: expected.rotation, duplicateOf: null, textSource: "layer", ...extra },
  });
  const gate = (outcomes: PageOutcome[], id: string) => evaluateRecordPagesGates(outcomes).find((g) => g.id === id)!;

  it("an unreadable page read as fine fails recall, and a fine page flagged is a false flag", () => {
    const outcomes = [page("a#p1", { quality: "unreadable", rotation: 0 }, "ok"), page("a#p2", { quality: "ok", rotation: 0 }, "low_confidence")];
    expect(gate(outcomes, "records.unreadable_recall")).toMatchObject({ status: "failed", failing: ["a#p1"] });
    expect(gate(outcomes, "records.false_flags")).toMatchObject({ status: "failed", failing: ["a#p2"] });
  });

  it("a repeat of the wrong page fails, and a gate with no page is never passed", () => {
    const outcomes = [page("a#p3", { quality: "duplicate", rotation: 0, duplicateOf: 1 }, "duplicate", { duplicateOf: 2 })];
    expect(gate(outcomes, "records.duplicate_recall").status).toBe("failed");
    expect(gate(outcomes, "records.blank_recall")).toMatchObject({ status: "failed", value: null });
    expect(gate(outcomes, "records.reader_unreadable_recall").status).toBe("awaiting live run");
  });
});

describe("cited spans", () => {
  it("every constructed citation lands as built: copied quotes kept with a span that holds them, altered ones dropped", async () => {
    const { runRecordSpanEvals } = await import("./records");
    const gates = runRecordSpanEvals();
    for (const g of gates.filter((g) => g.status !== "awaiting live run")) expect(g, g.id).toMatchObject({ status: "passed" });
  });
});
