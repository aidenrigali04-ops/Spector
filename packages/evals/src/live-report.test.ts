import type { RunEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { caseRecord, liveReport, renderLiveMarkdown, type CaseRecord } from "./live-report";
import type { CiteCheckCase } from "./schema";

const kase = (id: string, category: CiteCheckCase["category"], expectedBadge: CiteCheckCase["expectedBadge"]): CiteCheckCase => ({
  id,
  source: "t",
  reviewed: true,
  reviewer: "construction-verified:t",
  labelBasis: category === "real" ? "source_record" : "constructed",
  category,
  citation: "347 U.S. 483",
  expectedBadge,
});

let seq = 0;
const ev = (e: Record<string, unknown>) => ({ runId: "r", seq: seq++, at: "x", ...e }) as unknown as RunEvent;
const events = (outcomes: Array<[string, string, string]>, badge: string) => [
  ev({ type: "citation_extracted", citationId: "c0", rawText: "x", authorityKind: "case" }),
  ...outcomes.map(([kind, outcome, reason]) => ev({ type: "check_completed", citationId: "c0", kind, outcome, reason })),
  ev({ type: "badge_assigned", citationId: "c0", badge }),
];
const stage = (usd: number, calls = 1) => ({ calls, inputTokens: 1000 * calls, outputTokens: 100 * calls, cacheReadTokens: 0, cacheWriteTokens: 0, usd, ms: 10 });

const records: CaseRecord[] = [
  caseRecord({
    kase: kase("r1", "real", "verified"),
    events: events([["existence", "pass", "found"], ["proposition_support", "pass", "ok"]], "verified"),
    stages: { "support auditor": stage(0.1) },
    startedAt: "t",
    ms: 1000,
  }),
  caseRecord({
    kase: kase("u1", "unsupported_proposition", "unverified"),
    events: events([["existence", "pass", "found"], ["proposition_support", "fail", "the opinion does not say this"]], "unverified"),
    stages: { "support auditor": stage(0.2), "support tie-breaker": stage(0.6) },
    startedAt: "t",
    ms: 3000,
  }),
  caseRecord({
    kase: kase("f1", "fabricated", "unverified"),
    events: events([["existence", "fail", "no such case"]], "unverified"),
    stages: {},
    startedAt: "t",
    ms: 500,
  }),
  caseRecord({
    kase: kase("r2", "real", "verified"),
    events: events([["existence", "pass", "found"], ["treatment", "uncertain", "a source was down"]], "caution"),
    stages: { "support auditor": stage(0.1), "treatment classifier": stage(0.05, 3) },
    startedAt: "t",
    ms: 2000,
  }),
];

describe("caseRecord", () => {
  it("records expected vs got, the deciding check and its reason, and which stage decided", () => {
    expect(records[1]).toMatchObject({
      expectedBadge: "unverified",
      actualBadge: "unverified",
      correct: true,
      deciding: { kind: "proposition_support", outcome: "fail", reason: "the opinion does not say this", stage: "support tie-breaker" },
      usd: 0.8,
      tokens: { input: 2000, output: 200 },
    });
    expect(records[0]!.deciding).toBeNull();
    expect(records[2]!.deciding).toMatchObject({ kind: "existence", stage: "code" });
    expect(records[3]).toMatchObject({ correct: false, deciding: { kind: "treatment", stage: "treatment classifier" } });
  });
});

describe("liveReport", () => {
  const cases = [kase("r1", "real", "verified"), kase("u1", "unsupported_proposition", "unverified"), kase("f1", "fabricated", "unverified"), kase("r2", "real", "verified"), kase("m1", "misquote", "unverified")];
  const report = liveReport({ runId: "run-1", records, sample: cases, stoppedReason: "stopped at the spend cap (x)" });

  it("is marked partial with N of M cases when the run stopped early", () => {
    expect(report).toMatchObject({ partial: true, finished: 4, total: 5, stoppedReason: "stopped at the spend cap (x)" });
  });

  it("gives accuracy per category as k of n, and cost low / median / high", () => {
    expect(report.summary.categories.find((c) => c.category === "real")).toMatchObject({ correct: 1, cases: 2 });
    expect(report.summary.cost.totalUsd).toBeCloseTo(1.05, 9);
    expect(report.summary.cost.perCase).toEqual({ low: 0, median: expect.closeTo(0.125, 9), high: expect.closeTo(0.8, 9) });
    expect(report.summary.tiebreak).toEqual({ cases: 1, of: 3 });
  });

  it("compares the actual cost with the estimate's low and high for the cases that finished", () => {
    const e = report.summary.estimate;
    expect(e.lowUsd).toBeGreaterThan(0);
    expect(e.highUsd).toBeGreaterThan(e.lowUsd);
    expect(["below the low estimate", "between the low and high estimates", "above the high estimate"]).toContain(e.verdict);
  });

  it("renders markdown with k of n (no percentage under 30), the small-sample warning, and no provider or model names", () => {
    const md = renderLiveMarkdown(report);
    expect(md).toContain("PARTIAL: 4 of 5 cases");
    expect(md).toContain("1 of 2");
    expect(md).not.toMatch(/%/);
    expect(md).toMatch(/not a publishable accuracy figure/);
    expect(md).toContain("support tie-breaker");
    expect(md).not.toMatch(/gemini|claude|anthropic|google|opus|sonnet|haiku/i);
  });

  it("shows what cases stopped mid-way spent, unscored", () => {
    const r = liveReport({ runId: "r", records, sample: cases, unscoredUsd: 0.37 });
    expect(r.summary.cost.unscoredUsd).toBe(0.37);
    expect(renderLiveMarkdown(r)).toContain("$0.37 on cases stopped before they finished (not scored");
  });

  it("shows a percentage once a category has 30 or more cases", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      caseRecord({ kase: kase(`f${i}`, "fabricated", "unverified"), events: events([["existence", "fail", "x"]], "unverified"), stages: {}, startedAt: "t", ms: 1 }),
    );
    const md = renderLiveMarkdown(liveReport({ runId: "r", records: many, sample: many.map((r) => kase(r.caseId, "fabricated", "unverified")) }));
    expect(md).toContain("30 of 30 (100%)");
    expect(md).not.toContain("PARTIAL");
  });
});
