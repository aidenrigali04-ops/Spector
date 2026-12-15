import type { StructuredModel } from "@spector/brain";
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

describe("record support", () => {
  it("builds every case on its page, with both labels and all construction-verified", async () => {
    const { loadRecordSupportCases, recordSupportInput } = await import("./records");
    const cases = loadRecordSupportCases();
    expect(cases.length).toBeGreaterThanOrEqual(30);
    expect(cases.some((c) => c.expectedSupported) && cases.some((c) => !c.expectedSupported)).toBe(true);
    for (const c of cases) {
      const input = recordSupportInput(c);
      expect(c.pageText.slice(input.span.start, input.span.end), c.id).toBe(c.quote);
      expect(c.reviewer, c.id).toMatch(/^construction-verified:/);
    }
  });

  it("awaits a live run until one is recorded for this prompt, then replays it free", async () => {
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { checkRecordSupport, RECORD_SUPPORT_PROMPT_VERSION, userText } = await import("@spector/brain");
    const { loadRecordSupportCases, recordSupportInput, runRecordSupportEvals } = await import("./records");
    const { meteredModel } = await import("./run-store");
    const dir = mkdtempSync(join(tmpdir(), "support-"));
    const cases = loadRecordSupportCases();
    const byId = new Map(cases.map((c) => [c.id, c]));
    // A stand-in reviewer that answers each case as constructed.
    const standIn: StructuredModel = {
      async generate(req) {
        const claimId = /claim_id="([^"]*)"/.exec(userText(req.user))![1]!;
        const c = byId.get(claimId)!;
        const data = c.expectedSupported
          ? { claimId, verdict: "supported", supportingQuote: c.quote, reason: "Says so." }
          : { claimId, verdict: "unsupported", supportingQuote: "", reason: "Doesn't say so." };
        return { data: req.schema.parse(data), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
      },
    };
    const calls: import("./run-store").RecordedCall[] = [];
    for (const c of cases) {
      const m = meteredModel(c.id, standIn);
      await checkRecordSupport(recordSupportInput(c), m);
      calls.push(...m.calls);
    }
    const write = (name: string, body: unknown) => {
      const file = join(dir, name);
      writeFileSync(file, JSON.stringify(body));
      return file;
    };
    const none = await runRecordSupportEvals({ fixture: join(dir, "missing.json") });
    expect(none.map((g) => g.status)).toEqual(["awaiting live run", "awaiting live run"]);
    const stale = await runRecordSupportEvals({ fixture: write("stale.json", { promptVersion: "old", recordedAt: "", usd: 0, calls }) });
    expect(stale[0]!.status).toBe("awaiting live run");
    const replayed = await runRecordSupportEvals({ fixture: write("ok.json", { promptVersion: RECORD_SUPPORT_PROMPT_VERSION, recordedAt: "", usd: 0, calls }) });
    expect(replayed).toMatchObject([
      { id: "records.span_support", status: "provisional", value: 1 },
      { id: "records.span_unsupported_passed", status: "provisional", value: 0 },
    ]);
    // A case the recording can't answer (the set or prompt changed without a new live run) fails.
    const partial = calls.filter((c) => c.caseId !== cases[0]!.id);
    const missing = await runRecordSupportEvals({ fixture: write("partial.json", { promptVersion: RECORD_SUPPORT_PROMPT_VERSION, recordedAt: "", usd: 0, calls: partial }) });
    expect(missing.map((g) => g.status)).toEqual(["failed", "failed"]);
  });
});
