import type { CheckKind, CheckOutcome, RunEvent } from "@spector/core";
import { estimateLiveCost } from "./cost";
import type { CiteCheckOutcome } from "./metrics";
import { outcomeFor } from "./runner";
import type { CiteCheckCase } from "./schema";

/**
 * The live report: what each paid case concluded and cost, and what the run as a whole shows. Stages are
 * named by role ("support auditor"), never by provider or model.
 */

/** One stage's use within a case: cost and tokens as the spend ledger settled them, and time. */
export interface StageUse {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  usd: number;
  ms: number;
}

export interface CheckLine {
  kind: CheckKind;
  outcome: CheckOutcome;
  reason: string;
}

/** The check that set the badge, and the stage that decided it ("code" for a deterministic check). */
export interface Deciding {
  kind: CheckKind | "extraction" | "run";
  outcome: CheckOutcome | "error";
  reason: string;
  stage: string;
}

/** One line of `cases.jsonl`. */
export interface CaseRecord {
  caseId: string;
  category: CiteCheckCase["category"];
  expectedBadge: CiteCheckOutcome["expectedBadge"];
  actualBadge: CiteCheckOutcome["actualBadge"];
  correct: boolean;
  counted: boolean;
  provisional: boolean;
  checks: CheckLine[];
  /** Null when every check passed. */
  deciding: Deciding | null;
  stages: Record<string, StageUse>;
  usd: number;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  startedAt: string;
  ms: number;
  outcome: CiteCheckOutcome;
}

const SEVERITY: Partial<Record<CheckOutcome, number>> = { fail: 4, out_of_coverage: 3, uncertain: 2, warn: 1 };

function decidingStage(kind: CheckKind, stages: Record<string, StageUse>): string {
  const used = (s: string) => (stages[s]?.calls ?? 0) > 0;
  if (kind === "proposition_support") return used("support tie-breaker") ? "support tie-breaker" : used("support auditor") ? "support auditor" : "code";
  if (kind === "treatment" && used("treatment classifier")) return "treatment classifier";
  return "code";
}

export function caseRecord(input: {
  kase: CiteCheckCase;
  events: readonly RunEvent[];
  stages: Record<string, StageUse>;
  startedAt: string;
  ms: number;
  /** The scored outcome; computed from the events when absent. */
  outcome?: CiteCheckOutcome;
}): CaseRecord {
  const { kase, events, stages } = input;
  const outcome = input.outcome ?? outcomeFor(kase, [...events]);
  const primary = events.find((e) => e.type === "citation_extracted" && e.authorityKind === "case");
  const checks: CheckLine[] = [];
  for (const e of events) {
    if (e.type === "check_completed" && primary?.type === "citation_extracted" && e.citationId === primary.citationId) {
      checks.push({ kind: e.kind, outcome: e.outcome, reason: e.reason });
    }
  }
  let deciding: Deciding | null = null;
  if (outcome.error) deciding = { kind: "run", outcome: "error", reason: outcome.error, stage: "run" };
  else if (outcome.notExtracted) deciding = { kind: "extraction", outcome: "out_of_coverage", reason: "no case citation was found in the brief", stage: "code" };
  else {
    const worst = checks.reduce<CheckLine | null>((w, c) => ((SEVERITY[c.outcome] ?? 0) > (w ? (SEVERITY[w.outcome] ?? 0) : 0) ? c : w), null);
    if (worst) deciding = { ...worst, stage: decidingStage(worst.kind, stages) };
  }
  const all = Object.values(stages);
  const sum = (f: (s: StageUse) => number) => all.reduce((n, s) => n + f(s), 0);
  return {
    caseId: kase.id,
    category: kase.category,
    expectedBadge: outcome.expectedBadge,
    actualBadge: outcome.actualBadge,
    correct: outcome.actualBadge === outcome.expectedBadge && !outcome.error,
    counted: outcome.counted,
    provisional: outcome.provisional,
    checks,
    deciding,
    stages,
    usd: sum((s) => s.usd),
    tokens: { input: sum((s) => s.inputTokens), output: sum((s) => s.outputTokens), cacheRead: sum((s) => s.cacheReadTokens), cacheWrite: sum((s) => s.cacheWriteTokens) },
    startedAt: input.startedAt,
    ms: input.ms,
    outcome,
  };
}

/** Below this many cases a rate is shown as "k of n" only. */
export const MIN_CASES_FOR_PERCENT = 30;

export interface LiveReport {
  runId: string;
  generatedAt: string;
  partial: boolean;
  finished: number;
  total: number;
  stoppedReason: string | null;
  summary: {
    categories: Array<{ category: string; correct: number; cases: number; provisional: number }>;
    /** `totalUsd`: the finished cases; `unscoredUsd`: cases stopped before they finished (not scored). */
    cost: { totalUsd: number; unscoredUsd: number; perCase: { low: number; median: number; high: number } };
    /** Cases that went to the tie-breaker, of the cases the support auditor read. */
    tiebreak: { cases: number; of: number };
    /** The estimate for the cases that finished, and where the actual cost fell. */
    estimate: { lowUsd: number; highUsd: number; actualUsd: number; verdict: string };
    stages: Record<string, StageUse>;
    ms: number;
  };
  cases: CaseRecord[];
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export function liveReport(input: {
  runId: string;
  records: readonly CaseRecord[];
  /** The whole sample, finished or not. */
  sample: readonly CiteCheckCase[];
  stoppedReason?: string | null;
  generatedAt?: string;
  unscoredUsd?: number;
}): LiveReport {
  const records = [...input.records];
  const byCategory = new Map<string, { correct: number; cases: number; provisional: number }>();
  for (const r of records) {
    const c = byCategory.get(r.category) ?? { correct: 0, cases: 0, provisional: 0 };
    c.cases += 1;
    if (r.correct) c.correct += 1;
    if (r.provisional) c.provisional += 1;
    byCategory.set(r.category, c);
  }
  const stages: Record<string, StageUse> = {};
  for (const r of records) {
    for (const [name, s] of Object.entries(r.stages)) {
      const t = (stages[name] ??= { calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, usd: 0, ms: 0 });
      for (const k of Object.keys(t) as Array<keyof StageUse>) t[k] += s[k];
    }
  }
  const costs = records.map((r) => r.usd);
  const totalUsd = costs.reduce((a, b) => a + b, 0);
  const finishedIds = new Set(records.map((r) => r.caseId));
  const finishedCases = input.sample.filter((c) => finishedIds.has(c.id));
  const lowUsd = estimateLiveCost(finishedCases, "low").usd;
  const highUsd = estimateLiveCost(finishedCases, "high").usd;
  const verdict = totalUsd < lowUsd ? "below the low estimate" : totalUsd > highUsd ? "above the high estimate" : "between the low and high estimates";
  const read = (r: CaseRecord, s: string) => (r.stages[s]?.calls ?? 0) > 0;
  return {
    runId: input.runId,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    partial: records.length < input.sample.length,
    finished: records.length,
    total: input.sample.length,
    stoppedReason: input.stoppedReason ?? null,
    summary: {
      categories: [...byCategory.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([category, c]) => ({ category, ...c })),
      cost: { totalUsd, unscoredUsd: input.unscoredUsd ?? 0, perCase: { low: costs.length ? Math.min(...costs) : 0, median: median(costs), high: costs.length ? Math.max(...costs) : 0 } },
      tiebreak: { cases: records.filter((r) => read(r, "support tie-breaker")).length, of: records.filter((r) => read(r, "support auditor")).length },
      estimate: { lowUsd, highUsd, actualUsd: totalUsd, verdict },
      stages,
      ms: records.reduce((n, r) => n + r.ms, 0),
    },
    cases: records,
  };
}

const usd = (n: number) => `$${n.toFixed(n !== 0 && n < 0.01 ? 4 : 2)}`;
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const kOfN = (k: number, n: number) => (n >= MIN_CASES_FOR_PERCENT ? `${k} of ${n} (${Math.round((100 * k) / n)}%)` : `${k} of ${n}`);
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();

export function renderLiveMarkdown(report: LiveReport): string {
  const s = report.summary;
  const lines: string[] = [`# Live eval run ${report.runId}`, "", `Generated ${report.generatedAt}.`, ""];
  if (report.partial) {
    lines.push(`**PARTIAL: ${report.finished} of ${report.total} cases.** ${report.stoppedReason ? `The run ${report.stoppedReason}.` : "The run has not finished."} Resume it with \`--resume ${report.runId}\`.`, "");
  } else {
    lines.push(`All ${report.total} cases finished.`, "");
  }
  lines.push(
    "## Summary",
    "",
    `A sample of ${report.finished} cases is not a publishable accuracy figure: it shows where the pipeline goes wrong and what a case costs, nothing more.`,
    "",
    "| Category | Correct badge | Provisional labels |",
    "| --- | --- | --- |",
    ...s.categories.map((c) => `| ${c.category} | ${kOfN(c.correct, c.cases)} | ${c.provisional} |`),
    "",
    `- Total cost: ${usd(s.cost.totalUsd)} over ${report.finished} cases (per case: low ${usd(s.cost.perCase.low)}, median ${usd(s.cost.perCase.median)}, high ${usd(s.cost.perCase.high)}).`,
    ...(s.cost.unscoredUsd > 0 ? [`- Also spent: ${usd(s.cost.unscoredUsd)} on cases stopped before they finished (not scored; they run again on resume).`] : []),
    `- Estimate for these ${report.finished} cases: low ${usd(s.estimate.lowUsd)}, high ${usd(s.estimate.highUsd)}. Actual ${usd(s.estimate.actualUsd)}: ${s.estimate.verdict}.`,
    `- Tie-breaker: ${kOfN(s.tiebreak.cases, s.tiebreak.of)} cases the support auditor read went on to the tie-breaker.`,
    `- Time: ${secs(s.ms)} of case time in all.`,
    "",
    "| Stage | Calls | Input tokens | Output tokens | Cache read | Cost | Time |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...Object.entries(s.stages).map(([name, u]) => `| ${name} | ${u.calls} | ${u.inputTokens} | ${u.outputTokens} | ${u.cacheReadTokens} | ${usd(u.usd)} | ${secs(u.ms)} |`),
    "",
    "## Cases",
    "",
    "| Case | Category | Expected | Got | Deciding check | Decided by | Reason | Cost by stage | Tokens in/out | Time |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...report.cases.map((r) => {
      const d = r.deciding;
      const byStage = Object.entries(r.stages).map(([n, u]) => `${n} ${usd(u.usd)} (${u.inputTokens}/${u.outputTokens})`).join("; ") || "none";
      return `| ${r.caseId}${r.provisional ? " (provisional)" : ""} | ${r.category} | ${r.expectedBadge} | ${r.actualBadge}${r.correct ? "" : " ✗"} | ${d ? `${d.kind}: ${d.outcome}` : "every check passed"} | ${d?.stage ?? "-"} | ${cell(d?.reason ?? "")} | ${cell(byStage)} | ${r.tokens.input}/${r.tokens.output} | ${secs(r.ms)} |`;
    }),
    "",
  );
  return lines.join("\n");
}
