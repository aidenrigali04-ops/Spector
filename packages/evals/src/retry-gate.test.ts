import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { caseRecord, MAX_ATTEMPTS } from "./live-report";
import { buildReport, exitDecision, renderMarkdown } from "./report";
import { RunFolder } from "./run-store";
import type { CiteCheckCase } from "./schema";

const kase = (id: string): CiteCheckCase => ({
  id,
  source: "t",
  reviewed: true,
  reviewer: "r",
  labelBasis: "source_record",
  category: "real",
  citation: "347 U.S. 483",
  expectedBadge: "verified",
});
const ev = (e: Record<string, unknown>) => ({ runId: "r", seq: 0, at: "x", ...e }) as unknown as RunEvent;
const gap = [
  ev({ type: "citation_extracted", citationId: "c0", rawText: "x", authorityKind: "case" }),
  ev({ type: "check_completed", citationId: "c0", kind: "quote_fidelity", outcome: "uncertain", reason: "The opinion's text couldn't be fetched, so this couldn't be checked" }),
  ev({ type: "badge_assigned", citationId: "c0", badge: "caution" }),
];
const rec = (attempt: number, issues: Array<{ text: string; transient: boolean }> = []) =>
  caseRecord({ kase: kase("a"), events: gap, stages: {}, startedAt: "t", ms: 1, issues, attempt });

describe("retry cap", () => {
  it("allows at most 2 retries: the third not-scored try gives up, with its last reason", () => {
    expect(MAX_ATTEMPTS).toBe(3);
    expect(rec(1)).toMatchObject({ scored: false, attempt: 1, retry: true });
    expect(rec(2)).toMatchObject({ retry: true });
    const third = rec(3);
    expect(third).toMatchObject({ scored: false, attempt: 3, retry: false });
    expect(third.notScoredReason).toMatch(/^gave up after 3 tries: a source was unavailable/);
  });

  it("retries only an observed transient failure when one was observed; a persistent one is not retried", () => {
    expect(rec(1, [{ text: "a source rate-limited the run (HTTP 429)", transient: true }])).toMatchObject({ retry: true });
    const persistent = rec(1, [{ text: "the reader service rejected the request", transient: false }]);
    expect(persistent).toMatchObject({ scored: false, retry: false });
    expect(persistent.notScoredReason).toMatch(/^persistent: the reader service rejected/);
  });

  it("resume skips a case that gave up or is persistent, and counts every try", () => {
    const run = RunFolder.create(mkdtempSync(join(tmpdir(), "runs-")), { runId: "r", caseIds: ["a", "b"], selection: {}, today: "x" });
    run.append(rec(1));
    expect(run.attempts("a")).toBe(1);
    expect(run.remaining()).toEqual(["a", "b"]);
    run.append(rec(2));
    run.append(rec(3));
    expect(run.attempts("a")).toBe(3);
    expect(run.remaining()).toEqual(["b"]);
  });
});

describe("gate report with not-scored cases", () => {
  const outcome = { caseId: "b", category: "real" as const, expectedBadge: "verified" as const, actualBadge: "verified" as const, counted: true, provisional: false };

  it("states and lists them, cannot pass while a gate-counted one is not scored, and is absent otherwise", () => {
    const notScored = [{ caseId: "a", reason: "gave up after 3 tries: a source was unavailable", counted: true }];
    const report = buildReport({ outcomes: [outcome], mode: "live", generatedAt: "x", notScored });
    expect(report.notScored).toEqual(notScored);
    const d = exitDecision(report, null, { enforceGates: false });
    expect(d.code).toBe(1);
    expect(d.reasons.join("\n")).toMatch(/1 gate-counted case\(s\) not scored: a/);
    expect(renderMarkdown(report, { sections: [] })).toMatch(/Not scored: 1 case[\s\S]*\| a \| gave up after 3 tries/);
    expect("notScored" in buildReport({ outcomes: [outcome], mode: "fixtures", generatedAt: "x" })).toBe(false);
  });
});
