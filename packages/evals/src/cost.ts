import {
  FIXED_ROLES,
  PROVIDER_MODELS,
  type ModelBinding,
  type StructuredModel,
  type StructuredRequest,
  type StructuredResult,
} from "@spector/brain";
import type { CiteCheckCase } from "./schema";

/**
 * Published prices, USD per million tokens. INTERNAL: model ids appear only here and in the cost breakdown
 * of the internal report, never in anything users see.
 */
const PRICES: Record<string, { input: number; output: number; cacheRead: number; note?: string }> = {
  [PROVIDER_MODELS.opus]: { input: 4, output: 20, cacheRead: 0.2 },
  [PROVIDER_MODELS.sonnet]: { input: 2, output: 10, cacheRead: 0.1 },
  /** No cached-input price was given; cache reads are priced as input (the higher figure). */
  [PROVIDER_MODELS.haiku]: { input: 0.1, output: 0.5, cacheRead: 0.1 },
  /** Owner-supplied (2026-12-05); output includes thinking. The model id itself is set by GEMINI_AUDITOR_MODEL. */
  [PROVIDER_MODELS.geminiAuditor]: { input: 3, output: 15, cacheRead: 0.15 },
};
/** A model with no listed price is priced high, so an unknown model can't slip under the cap. */
const UNKNOWN_PRICE = { input: 20, output: 100, cacheRead: 20, note: "unknown model, priced high" };

const priceOf = (model: string): { input: number; output: number; cacheRead: number; note?: string } =>
  PRICES[model] ?? UNKNOWN_PRICE;

/**
 * Token estimates per call, conservative. Support reads the whole opinion (capped at 400,000 characters,
 * about 100,000 tokens; most opinions are far shorter) and may think at length. The treatment classifier
 * reads one search snippet at a time, at most ten per case.
 */
const SUPPORT_INPUT_TOKENS = 25_000;
const AUDITOR_OUTPUT_TOKENS = 6_000;
const TIEBREAK_OUTPUT_TOKENS = 12_000;
const TREATMENT_INPUT_TOKENS = 1_500;
const TREATMENT_OUTPUT_TOKENS = 500;
const SNIPPETS_PER_CASE = 10;

export interface CostLine {
  role: string;
  model: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  usd: number;
  note?: string;
}

export interface CostEstimate {
  usd: number;
  breakdown: CostLine[];
  /** CourtListener requests the run would make (one lookup per case, two per treatment search). */
  courtListenerRequests: number;
}

/** Cases whose case exists, so the model checks run (a fabricated citation stops at existence). */
const reachesModels = (c: CiteCheckCase) => c.category !== "fabricated";

/**
 * What a live run over `cases` would cost, from the token estimates above times the published prices.
 * Assumes the worst plausible path: the tie-breaker runs on every case the auditor would not call
 * supported (unsupported propositions) plus one case in five; treatment classifies ten snippets for
 * every case that reaches it.
 */
export function estimateLiveCost(cases: readonly CiteCheckCase[]): CostEstimate {
  const reaching = cases.filter(reachesModels);
  const tiebreaks = reaching.filter((c) => c.category === "unsupported_proposition").length + Math.ceil(reaching.length / 5);
  const line = (role: string, binding: ModelBinding, calls: number, inTok: number, outTok: number): CostLine => {
    const price = priceOf(binding.model);
    const inputTokens = calls * inTok;
    const outputTokens = calls * outTok;
    return {
      role,
      model: binding.model,
      calls,
      inputTokens,
      outputTokens,
      usd: (inputTokens * price.input + outputTokens * price.output) / 1_000_000,
      ...(price.note ? { note: price.note } : {}),
    };
  };
  const breakdown = [
    line("support auditor", FIXED_ROLES.auditor, reaching.length, SUPPORT_INPUT_TOKENS, AUDITOR_OUTPUT_TOKENS),
    line("support tie-breaker", FIXED_ROLES.tiebreaker, tiebreaks, SUPPORT_INPUT_TOKENS, TIEBREAK_OUTPUT_TOKENS),
    line(
      "treatment classifier",
      FIXED_ROLES.treatmentClassifier,
      reaching.length * SNIPPETS_PER_CASE,
      TREATMENT_INPUT_TOKENS,
      TREATMENT_OUTPUT_TOKENS,
    ),
  ];
  return {
    usd: breakdown.reduce((sum, l) => sum + l.usd, 0),
    breakdown,
    courtListenerRequests: cases.length + reaching.length * 2,
  };
}

export const DEFAULT_LIVE_BUDGET_USD = 25;
/** CourtListener's default allowance is 125 general-API requests a day. */
export const DEFAULT_LIVE_COURTLISTENER_BUDGET = 100;

/**
 * A live run starts only when the owner has approved it in chat (EVALS_LIVE_CONFIRMED=yes, set only then)
 * and the estimate is within EVALS_LIVE_BUDGET_USD (default 25) and the CourtListener allowance
 * (EVALS_LIVE_COURTLISTENER_BUDGET, default 100 requests).
 */
export function liveRunAllowed(
  cases: readonly CiteCheckCase[],
  env: Record<string, string | undefined>,
): { ok: boolean; estimate: CostEstimate; budgetUsd: number; reasons: string[] } {
  const estimate = estimateLiveCost(cases);
  const reasons: string[] = [];
  const budgetUsd = Number(env.EVALS_LIVE_BUDGET_USD?.trim() || DEFAULT_LIVE_BUDGET_USD);
  const clBudget = Number(env.EVALS_LIVE_COURTLISTENER_BUDGET?.trim() || DEFAULT_LIVE_COURTLISTENER_BUDGET);
  if (env.EVALS_LIVE_CONFIRMED !== "yes") {
    reasons.push("EVALS_LIVE_CONFIRMED is not \"yes\". A live run needs the owner's approval in chat first.");
  }
  if (!Number.isFinite(budgetUsd) || budgetUsd <= 0) {
    reasons.push("EVALS_LIVE_BUDGET_USD must be a positive number of dollars.");
  } else if (estimate.usd > budgetUsd) {
    reasons.push(`The estimate ($${estimate.usd.toFixed(2)}) is over the budget ($${budgetUsd.toFixed(2)}).`);
  }
  if (!Number.isFinite(clBudget) || estimate.courtListenerRequests > clBudget) {
    reasons.push(
      `The run would make about ${estimate.courtListenerRequests} CourtListener requests, over the allowance of ${clBudget}. Use --sample N.`,
    );
  }
  return { ok: reasons.length === 0, estimate, budgetUsd, reasons };
}

/** What a call actually cost, from its reported usage and the published prices. */
export function callCost(binding: ModelBinding, usage: StructuredResult<unknown>["usage"]): number {
  const p = priceOf(binding.model);
  const freshInput = Math.max(0, usage.inputTokens - usage.cacheReadTokens);
  return (freshInput * p.input + usage.cacheReadTokens * p.cacheRead + usage.outputTokens * p.output) / 1_000_000;
}

/** A running total of live spend (spec section 2: a run stops early when it would exceed the cap). */
export class SpendMeter {
  usd = 0;
  calls = 0;
  constructor(readonly budgetUsd: number) {}
  record(binding: ModelBinding, usage: StructuredResult<unknown>["usage"]): void {
    this.usd += callCost(binding, usage);
    this.calls += 1;
  }
  /**
   * Why the run must stop before starting another case, or null. `nextCaseUsd` is the estimated cost of
   * one more case: the run stops while it can still finish that case under the cap.
   */
  stopReason(nextCaseUsd: number): string | null {
    if (this.usd + nextCaseUsd <= this.budgetUsd) return null;
    const usd = (n: number) => "$" + n.toFixed(2);
    return `spend so far ${usd(this.usd)} plus the next case (about ${usd(nextCaseUsd)}) would exceed the ${usd(this.budgetUsd)} budget`;
  }
}

/** Wraps the real model so every call's usage is metered. */
export class MeteredModel implements StructuredModel {
  constructor(
    private readonly inner: StructuredModel,
    private readonly meter: SpendMeter,
  ) {}
  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const result = await this.inner.generate(req);
    this.meter.record(req.binding, result.usage);
    return result;
  }
}

/** The estimated cost of one more case, for the meter (the plan's estimate divided over its cases). */
export function perCaseEstimate(cases: readonly CiteCheckCase[]): number {
  return cases.length === 0 ? 0 : estimateLiveCost(cases).usd / cases.length;
}
