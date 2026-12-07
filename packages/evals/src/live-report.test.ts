import type { RunEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { estimateLiveCost } from "./cost";
import { caseRecord, liveReport, renderLiveMarkdown, type CaseRecord } from "./live-report";
import type { CiteCheckCase } from "./schema";

const kase = (id: string, category: CiteCheckCase["category"], expectedBadge: CiteCheckCase["expectedBadge"]): CiteCheckCase => ({
  id,
  source: "t",
  reviewed: true,
  reviewer: "construction-verified:t",
  labelBasis: category === "real" ? "source_record" : category === "negative_treatment" ? "official_table" : "constructed",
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
const rec = (k: CiteCheckCase, ev: RunEvent[], stages: CaseRecord["stages"] = {}, issues: string[] = []) =>
  caseRecord({ kase: k, events: ev, stages, startedAt: "t", ms: 1000, issues });

const records: CaseRecord[] = [
  rec(kase("r1", "real", "verified"), events([["existence", "pass", "found"], ["proposition_support", "pass", "ok"]], "verified"), { "support auditor": stage(0.1) }),
  rec(
    kase("u1", "unsupported_proposition", "unverified"),
    events([["existence", "pass", "found"], ["proposition_support", "fail", "the opinion does not say this"]], "unverified"),
    { "support auditor": stage(0.2), "support tie-breaker": stage(0.6) },
  ),
  rec(kase("f1", "fabricated", "unverified"), events([["existence", "fail", "no such case"]], "unverified")),
  rec(kase("n1", "negative_treatment", "caution"), events([["existence", "pass", "found"], ["treatment", "warn", "overruled"]], "caution"), { "treatment classifier": stage(0.05, 3) }),
  rec(kase("n2", "negative_treatment", "caution"), events([["existence", "pass", "found"], ["treatment", "uncertain", "the classifier could not tell"]], "caution"), { "treatment classifier": stage(0.05, 3) }),
];

describe("caseRecord", () => {
  it("scores with the gate definitions: an amber overruled case is right only when the treatment check flagged it", () => {
    expect(records[3]).toMatchObject({ scored: true, correct: true });
    expect(records[4]).toMatchObject({ scored: true, correct: false, deciding: { kind: "treatment", stage: "treatment classifier" } });
  });

  it("records expected vs got, the deciding check and the stage that decided", () => {
    expect(records[1]).toMatchObject({
      expectedBadge: "unverified",
      actualBadge: "unverified",
      provisional: true,
      deciding: { kind: "proposition_support", outcome: "fail", reason: "the opinion does not say this", stage: "support tie-breaker" },
      usd: 0.8,
      tokens: { input: 2000, output: 200 },
    });
    expect(records[0]!.deciding).toBeNull();
    expect(records[2]!.deciding).toMatchObject({ kind: "existence", stage: "code" });
  });

  it("does not score a result from an outage, a rate limit, a model error or a run error, and says why", () => {
    const outage = rec(kase("r9", "real", "verified"), events([["existence", "uncertain", "CourtListener could not be reached."]], "caution"));
    expect(outage).toMatchObject({ scored: false, correct: null });
    expect(outage.notScoredReason).toMatch(/source was unavailable/);
    const limited = rec(kase("n9", "negative_treatment", "caution"), events([["treatment", "out_of_coverage", "CourtListener is limiting requests right now."]], "caution"));
    expect(limited.scored).toBe(false);
    const observed = rec(kase("f9", "fabricated", "unverified"), events([["existence", "fail", "no such case"]], "unverified"), {}, ["the treatment classifier failed (provider)"]);
    expect(observed).toMatchObject({ scored: false, notScoredReason: "the treatment classifier failed (provider)" });
  });

  it("maps a raw error to a plain reason, keeping the raw text only in the record's rawError", () => {
    const k = kase("e1", "real", "verified");
    const r = caseRecord({
      kase: k,
      events: [],
      stages: {},
      startedAt: "t",
      ms: 1,
      outcome: { caseId: "e1", category: "real", expectedBadge: "verified", actualBadge: "out_of_coverage", counted: true, provisional: false, error: "404 model claude-secret-9 not found" },
    });
    expect(r.scored).toBe(false);
    expect(r.deciding!.reason).not.toContain("claude-secret-9");
    expect(r.notScoredReason).not.toContain("claude-secret-9");
    expect(r.rawError).toContain("claude-secret-9");
    expect(renderLiveMarkdown(liveReport({ runId: "r", records: [r], sample: [k] }))).not.toContain("claude-secret-9");
  });
});

describe("liveReport", () => {
  const sample = [...records.map((r) => kase(r.caseId, r.category, r.expectedBadge)), kase("m1", "misquote", "unverified")];
  const report = liveReport({ runId: "run-1", records, sample, stoppedReason: "stopped at the spend cap (x)" });

  it("says so at the top when the auditor ran on the test stand-in, and says nothing otherwise", () => {
    const standIn = renderLiveMarkdown(liveReport({ runId: "run-1", records, sample, auditorStandIn: true }));
    expect(standIn).toContain("**Test configuration: auditor stand-in.**");
    expect(standIn).toContain("must not be published");
    expect(renderLiveMarkdown(report)).not.toContain("stand-in");
    expect(report.auditorStandIn).toBe(false);
  });

  it("is marked partial when the run stopped early", () => {
    expect(report).toMatchObject({ partial: true, total: 6, stoppedReason: "stopped at the spend cap (x)" });
    expect(renderLiveMarkdown(report)).toContain("PARTIAL: 4 of 6 cases scored");
  });

  it("never counts a provisional label in k of n, and lists it in its own block", () => {
    expect(report.summary.categories.find((c) => c.category === "unsupported_proposition")).toBeUndefined();
    expect(report.summary.categories.find((c) => c.category === "negative_treatment")).toMatchObject({ correct: 1, scored: 2, notScored: 0 });
    const md = renderLiveMarkdown(report);
    expect(md).toContain("Provisional labels: shown for reading, not counted");
    expect(md.split("Provisional labels")[1]).toContain("u1");
  });

  it("shows scored and not-scored counts separately", () => {
    const outage = rec(kase("r9", "real", "verified"), events([["existence", "uncertain", "CourtListener could not be reached."]], "caution"), { "support auditor": stage(0.3) });
    const r = liveReport({ runId: "r", records: [...records, outage], sample: [...sample, kase("r9", "real", "verified")] });
    expect(r.summary.categories.find((c) => c.category === "real")).toMatchObject({ correct: 1, scored: 1, notScored: 1 });
    expect(r.summary).toMatchObject({ scored: 4, notScored: 1, provisional: 1 });
    const md = renderLiveMarkdown(r);
    expect(md).toContain("Not scored");
    expect(md).toMatch(/r9.*source was unavailable/);
  });

  it("compares all spend, scored, not scored and partly done, with the estimate, and says when the run is partial", () => {
    const r = liveReport({ runId: "r", records, sample, extraSpend: { earlierAttemptsUsd: 0.2, partlyDoneUsd: 0.37, partlyDoneIds: ["m1"] } });
    const e = r.summary.estimate;
    expect(e.actualUsd).toBeCloseTo(0.1 + 0.8 + 0 + 0.05 + 0.05 + 0.2 + 0.37, 9);
    expect(e.lowUsd).toBeCloseTo(estimateLiveCost(sample, "low").usd, 9);
    const md = renderLiveMarkdown(r);
    expect(md).toContain("all spend");
    expect(md).toContain("$0.37 on cases stopped part-way");
    expect(md).toMatch(/partial run: the estimate covers only the \d+ cases started/);
  });

  it("gives cost low / median / high and the tie-breaker rate", () => {
    expect(report.summary.cost.perCase).toEqual({ low: 0, median: expect.closeTo(0.05, 9), high: expect.closeTo(0.8, 9) });
    expect(report.summary.tiebreak).toEqual({ cases: 1, of: 2 });
  });

  it("renders no percentage under 30, the small-sample warning, and no provider or model names", () => {
    const md = renderLiveMarkdown(report);
    expect(md).toContain("1 of 2");
    expect(md).not.toMatch(/%/);
    expect(md).toMatch(/not a publishable accuracy figure/);
    expect(md).not.toMatch(/gemini|claude|anthropic|google|opus|sonnet|haiku/i);
  });

  it("shows a percentage once a category has 30 or more scored cases", () => {
    const many = Array.from({ length: 30 }, (_, i) => rec(kase(`f${i}`, "fabricated", "unverified"), events([["existence", "fail", "x"]], "unverified")));
    const md = renderLiveMarkdown(liveReport({ runId: "r", records: many, sample: many.map((r) => kase(r.caseId, "fabricated", "unverified")) }));
    expect(md).toContain("30 of 30 (100%)");
    expect(md).not.toContain("PARTIAL");
  });
});
