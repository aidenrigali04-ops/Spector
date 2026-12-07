import type { CheckKind, CheckOutcome, RunEvent } from "@spector/core";
import { estimateLiveCost } from "./cost";
import { scoreOutcome, type CiteCheckOutcome } from "./metrics";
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

/** Tries a case gets in all: the first run and at most 2 retries on resume. Then it is not scored for good. */
export const MAX_ATTEMPTS = 3;

/** A failure seen while a case ran. `transient`: worth a retry (429, 5xx, no answer); false when it would recur. */
export interface Issue {
  text: string;
  transient: boolean;
}

/** One line of `cases.jsonl` (scored) or `notscored.jsonl` (not scored: retried on resume while `retry`). */
export interface CaseRecord {
  caseId: string;
  category: CiteCheckCase["category"];
  expectedBadge: CiteCheckOutcome["expectedBadge"];
  actualBadge: CiteCheckOutcome["actualBadge"];
  /**
   * False when the result came from an outage, a rate limit, a model or reader failure, a refusal or a run
   * error: such a case is never right and never wrong (`notScoredReason` says why).
   */
  scored: boolean;
  notScoredReason: string | null;
  /** Which try of this case this was (1 for the first run). */
  attempt: number;
  /** Not scored, and a resume should run it again: a transient or unknown failure, under MAX_ATTEMPTS tries. */
  retry: boolean;
  /** Right or wrong by the gate definitions (metrics.ts `scoreOutcome`); null when not scored. */
  correct: boolean | null;
  counted: boolean;
  /** A label that is not final (proposition support without a human label): shown, never counted. */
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
  /** The raw error text, for the git-ignored run folder only; never rendered. */
  rawError?: string;
}

const SEVERITY: Partial<Record<CheckOutcome, number>> = { fail: 4, out_of_coverage: 3, uncertain: 2, warn: 1 };

function decidingStage(kind: CheckKind, stages: Record<string, StageUse>): string {
  const used = (s: string) => (stages[s]?.calls ?? 0) > 0;
  if (kind === "proposition_support") return used("support tie-breaker") ? "support tie-breaker" : used("support auditor") ? "support auditor" : "code";
  if (kind === "treatment" && used("treatment classifier")) return "treatment classifier";
  return "code";
}

/** Check reasons that mean a source could not be asked (brain copy: lookup, treatment, opinion text, quote). */
const OUTAGE_REASON =
  /couldn't be fetched|could not be reached|limiting requests|stopped answering|not set up|didn't finish|unavailable|try again|search is down|could not be asked/i;

/** Error texts that are already plain (brain `publicErrorMessage`); anything else is replaced. */
const PLAIN_ERRORS = [
  "Spector couldn't complete this request. Try rephrasing it.",
  "The answer was too long to finish. Try narrowing the question.",
  "Spector is not fully configured yet.",
  "This check was stopped.",
  "This run stopped because Spector reached its spending limit. Nothing more was checked.",
  "Spector hit a problem generating this answer. Please try again.",
  "Something went wrong. Please try again.",
];
export const plainError = (raw: string) =>
  PLAIN_ERRORS.includes(raw) ? raw : "The run failed; the details are kept in the run folder.";

export function caseRecord(input: {
  kase: CiteCheckCase;
  events: readonly RunEvent[];
  stages: Record<string, StageUse>;
  startedAt: string;
  ms: number;
  /** The scored outcome; computed from the events when absent. */
  outcome?: CiteCheckOutcome;
  /** Failures seen while the case ran (a source down or rate limited, a model or reader error). */
  issues?: readonly (Issue | string)[];
  /** Which try of the case this is (default 1). */
  attempt?: number;
}): CaseRecord {
  const { kase, events, stages } = input;
  const raw = input.outcome ?? outcomeFor(kase, [...events]);
  const outcome: CiteCheckOutcome = raw.error ? { ...raw, error: plainError(raw.error) } : raw;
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
  const outage = checks.find((c) => c.outcome !== "pass" && c.outcome !== "not_applicable" && OUTAGE_REASON.test(c.reason));
  const issues = (input.issues ?? []).map((i) => (typeof i === "string" ? { text: i, transient: true } : i));
  const texts = [...new Set(issues.map((i) => i.text))];
  const base = outcome.error
    ? `the run failed: ${outcome.error}`
    : texts.length > 0
      ? texts.join("; ")
      : outage
        ? `a source was unavailable (${outage.kind} check)`
        : null;
  // Retry only what may pass next time: an observed transient failure, or (where nothing was observed: a run
  // error, a reason-text match) an unknown one. Never past MAX_ATTEMPTS tries in all, on any path.
  const attempt = input.attempt ?? 1;
  const retryable = base !== null && (issues.length === 0 || issues.some((i) => i.transient));
  let notScoredReason = base;
  let retry = false;
  if (base !== null) {
    if (!retryable) notScoredReason = `persistent: ${base}`;
    else if (attempt >= MAX_ATTEMPTS) notScoredReason = `gave up after ${attempt} tries: ${base}`;
    else retry = true;
  }
  const all = Object.values(stages);
  const sum = (f: (s: StageUse) => number) => all.reduce((n, s) => n + f(s), 0);
  return {
    caseId: kase.id,
    category: kase.category,
    expectedBadge: outcome.expectedBadge,
    actualBadge: outcome.actualBadge,
    scored: notScoredReason === null,
    notScoredReason,
    attempt,
    retry,
    correct: notScoredReason === null ? scoreOutcome(outcome) : null,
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
    ...(raw.error && raw.error !== outcome.error ? { rawError: raw.error } : {}),
  };
}

/** Below this many cases a rate is shown as "k of n" only. */
export const MIN_CASES_FOR_PERCENT = 30;

export interface LiveReport {
  runId: string;
  generatedAt: string;
  /** Some case of the sample has no scored (or provisional) result yet. */
  partial: boolean;
  total: number;
  stoppedReason: string | null;
  /** The auditor ran on the test stand-in (same family as the tie-breaker): not the product's configuration. */
  auditorStandIn: boolean;
  summary: {
    /** Counted (non-provisional) cases only: right of scored, and how many were not scored. */
    categories: Array<{ category: string; correct: number; scored: number; notScored: number }>;
    scored: number;
    notScored: number;
    provisional: number;
    notRun: number;
    /** `totalUsd`: every case with a result; `allUsd` adds earlier attempts and cases stopped part-way. */
    cost: { totalUsd: number; allUsd: number; earlierAttemptsUsd: number; partlyDoneUsd: number; perCase: { low: number; median: number; high: number } };
    /** Cases that went to the tie-breaker, of the cases the support auditor read. */
    tiebreak: { cases: number; of: number };
    /** The estimate for every case started, and where all spend fell. */
    estimate: { cases: number; lowUsd: number; highUsd: number; actualUsd: number; verdict: string };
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
  /** The latest result per case: scored, not scored or provisional. */
  records: readonly CaseRecord[];
  /** The whole sample, finished or not. */
  sample: readonly CiteCheckCase[];
  stoppedReason?: string | null;
  auditorStandIn?: boolean;
  generatedAt?: string;
  /** Spend not in `records`: earlier attempts of retried cases, and cases stopped part-way. */
  extraSpend?: { earlierAttemptsUsd?: number; partlyDoneUsd?: number; partlyDoneIds?: readonly string[] };
}): LiveReport {
  const records = [...input.records];
  const counted = records.filter((r) => !r.provisional);
  const byCategory = new Map<string, { correct: number; scored: number; notScored: number }>();
  for (const r of counted) {
    const c = byCategory.get(r.category) ?? { correct: 0, scored: 0, notScored: 0 };
    if (r.scored) {
      c.scored += 1;
      if (r.correct) c.correct += 1;
    } else c.notScored += 1;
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
  const earlierAttemptsUsd = input.extraSpend?.earlierAttemptsUsd ?? 0;
  const partlyDoneUsd = input.extraSpend?.partlyDoneUsd ?? 0;
  const allUsd = totalUsd + earlierAttemptsUsd + partlyDoneUsd;
  const started = new Set([...records.map((r) => r.caseId), ...(input.extraSpend?.partlyDoneIds ?? [])]);
  const startedCases = input.sample.filter((c) => started.has(c.id));
  const lowUsd = estimateLiveCost(startedCases, "low").usd;
  const highUsd = estimateLiveCost(startedCases, "high").usd;
  const verdict = allUsd < lowUsd ? "below the low estimate" : allUsd > highUsd ? "above the high estimate" : "between the low and high estimates";
  const read = (r: CaseRecord, s: string) => (r.stages[s]?.calls ?? 0) > 0;
  const done = new Set(records.filter((r) => r.scored).map((r) => r.caseId));
  const withResult = new Set(records.map((r) => r.caseId));
  return {
    runId: input.runId,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    partial: input.sample.some((c) => !done.has(c.id)),
    total: input.sample.length,
    stoppedReason: input.stoppedReason ?? null,
    auditorStandIn: input.auditorStandIn ?? false,
    summary: {
      categories: [...byCategory.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([category, c]) => ({ category, ...c })),
      scored: counted.filter((r) => r.scored).length,
      notScored: records.filter((r) => !r.scored).length,
      provisional: records.filter((r) => r.provisional && r.scored).length,
      notRun: input.sample.filter((c) => !withResult.has(c.id)).length,
      cost: {
        totalUsd,
        allUsd,
        earlierAttemptsUsd,
        partlyDoneUsd,
        perCase: { low: costs.length ? Math.min(...costs) : 0, median: median(costs), high: costs.length ? Math.max(...costs) : 0 },
      },
      tiebreak: { cases: records.filter((r) => read(r, "support tie-breaker")).length, of: records.filter((r) => read(r, "support auditor")).length },
      estimate: { cases: startedCases.length, lowUsd, highUsd, actualUsd: allUsd, verdict },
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

function caseRow(r: CaseRecord, verdict: string): string {
  const d = r.deciding;
  const byStage = Object.entries(r.stages).map(([n, u]) => `${n} ${usd(u.usd)} (${u.inputTokens}/${u.outputTokens})`).join("; ") || "none";
  return `| ${r.caseId} | ${r.category} | ${r.expectedBadge} | ${r.actualBadge} | ${verdict} | ${d ? `${d.kind}: ${d.outcome}` : "every check passed"} | ${d?.stage ?? "-"} | ${cell(d?.reason ?? "")} | ${cell(byStage)} | ${r.tokens.input}/${r.tokens.output} | ${secs(r.ms)} |`;
}
const CASE_HEAD = [
  "| Case | Category | Expected | Got | Result | Deciding check | Decided by | Reason | Cost by stage | Tokens in/out | Time |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
];

export function renderLiveMarkdown(report: LiveReport): string {
  const s = report.summary;
  const lines: string[] = [`# Live eval run ${report.runId}`, "", `Generated ${report.generatedAt}.`, ""];
  const counts = `${s.notScored} not scored, ${s.provisional} provisional, ${s.notRun} not run`;
  if (report.auditorStandIn) {
    lines.push(
      "**Test configuration: auditor stand-in.** The support auditor ran on a model from the same family as the tie-breaker, not on the second model family the product uses. These results show whether the pipeline works end to end and what a case costs. They are not the product's accuracy and must not be published or compared with a run on the product's configuration.",
      "",
    );
  }
  if (report.partial) {
    lines.push(
      `**PARTIAL: ${s.scored} of ${report.total} cases scored** (${counts}). ${report.stoppedReason ? `The run ${report.stoppedReason}.` : ""} Resume it with \`--resume ${report.runId}\`: cases not run and cases not scored run again.`,
      "",
    );
  } else {
    lines.push(`All ${report.total} cases finished: ${s.scored} scored, ${s.provisional} provisional.`, "");
  }
  const scored = report.cases.filter((r) => r.scored && !r.provisional);
  const notScored = report.cases.filter((r) => !r.scored);
  const provisional = report.cases.filter((r) => r.scored && r.provisional);
  const partialNote = report.partial ? ` This is a partial run: the estimate covers only the ${s.estimate.cases} cases started so far.` : "";
  lines.push(
    "## Summary",
    "",
    `A sample of ${s.scored} scored cases is not a publishable accuracy figure: it shows where the pipeline goes wrong and what a case costs, nothing more. Cases with provisional labels and cases not scored are never in "k of n".`,
    "",
    "| Category | Right (of scored) | Not scored |",
    "| --- | --- | --- |",
    ...s.categories.map((c) => `| ${c.category} | ${kOfN(c.correct, c.scored)} | ${c.notScored} |`),
    "",
    `- Scored: ${s.scored}. Not scored (an outage, a rate limit, a model or reader error): ${s.notScored}. Provisional: ${s.provisional}. Not run: ${s.notRun}.`,
    `- Cost of the cases with a result: ${usd(s.cost.totalUsd)} (per case: low ${usd(s.cost.perCase.low)}, median ${usd(s.cost.perCase.median)}, high ${usd(s.cost.perCase.high)}).`,
    ...(s.cost.earlierAttemptsUsd > 0 ? [`- Also spent: ${usd(s.cost.earlierAttemptsUsd)} on earlier attempts of cases run again.`] : []),
    ...(s.cost.partlyDoneUsd > 0 ? [`- Also spent: ${usd(s.cost.partlyDoneUsd)} on cases stopped part-way (not scored; they run again on resume).`] : []),
    `- Actual cost, all spend (scored, not scored, earlier attempts and cases stopped part-way): ${usd(s.estimate.actualUsd)}, against the estimate for the ${s.estimate.cases} cases started: low ${usd(s.estimate.lowUsd)}, high ${usd(s.estimate.highUsd)}. That is ${s.estimate.verdict}.${partialNote}`,
    `- Tie-breaker: ${kOfN(s.tiebreak.cases, s.tiebreak.of)} cases the support auditor read went on to the tie-breaker.`,
    `- Time: ${secs(s.ms)} of case time in all.`,
    "",
    "| Stage | Calls | Input tokens | Output tokens | Cache read | Cost | Time |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...Object.entries(s.stages).map(([name, u]) => `| ${name} | ${u.calls} | ${u.inputTokens} | ${u.outputTokens} | ${u.cacheReadTokens} | ${usd(u.usd)} | ${secs(u.ms)} |`),
    "",
    "## Scored cases",
    "",
    ...CASE_HEAD,
    ...scored.map((r) => caseRow(r, r.correct ? "right" : "wrong")),
    "",
  );
  if (notScored.length > 0) {
    lines.push("## Not scored", "", `Never right and never wrong. A resume runs them again unless they are persistent or gave up after ${MAX_ATTEMPTS} tries.`, "", ...CASE_HEAD, ...notScored.map((r) => caseRow(r, `not scored: ${cell(r.notScoredReason ?? "")}`)), "");
  }
  if (provisional.length > 0) {
    lines.push("## Provisional labels: shown for reading, not counted", "", ...CASE_HEAD, ...provisional.map((r) => caseRow(r, r.correct ? "agrees" : "disagrees")), "");
  }
  return lines.join("\n");
}
