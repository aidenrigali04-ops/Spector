import { FIXED_ROLES, highestModelPrice, priceForModel, type ModelBinding, type SpendStatus } from "@spector/brain";
import type { CiteCheckCase } from "./schema";

/**
 * Prices come from profiles.ts (MODEL_PRICES), the only place model ids and their prices live. An estimate for
 * a model with no price uses the highest listed price; the spend ledger refuses to run such a model at all.
 */
function priceOf(model: string): { input: number; output: number; tier: string; note?: string } {
  const p = priceForModel(model);
  if (p) return { input: p.inputPerMTok, output: p.outputPerMTok, tier: p.ledgerKey };
  const top = highestModelPrice();
  return { input: top.inputPerMTok, output: top.outputPerMTok, tier: "unpriced", note: "no price listed, estimated at the highest" };
}

/**
 * Token estimates per call, conservative. Support reads the whole opinion (capped at 400,000 characters,
 * about 100,000 tokens; most opinions are far shorter) and may think at length. The treatment classifier
 * reads one search snippet at a time, at most ten per case. Cache discounts are ignored (all input at full price).
 */
export const TOKEN_ASSUMPTIONS = {
  supportInput: 25_000,
  auditorOutput: 6_000,
  tiebreakOutput: 12_000,
  treatmentInput: 1_500,
  treatmentOutput: 500,
  snippetsPerCase: 10,
} as const;
const A = TOKEN_ASSUMPTIONS;

export interface CostLine {
  role: string;
  /** The price tier ("top", "auditor"...), never a model id. */
  tier: string;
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

function line(role: string, binding: ModelBinding, calls: number, inTok: number, outTok: number): CostLine {
  const price = priceOf(binding.model);
  const inputTokens = calls * inTok;
  const outputTokens = calls * outTok;
  return {
    role,
    tier: price.tier,
    calls,
    inputTokens,
    outputTokens,
    usd: (inputTokens * price.input + outputTokens * price.output) / 1_000_000,
    ...(price.note ? { note: price.note } : {}),
  };
}

/** The model calls for `citations` case citations that reach the model checks, `tiebreaks` of them disputed. */
function checkLines(citations: number, tiebreaks: number): CostLine[] {
  return [
    line("support auditor", FIXED_ROLES.auditor, citations, A.supportInput, A.auditorOutput),
    line("support tie-breaker", FIXED_ROLES.tiebreaker, tiebreaks, A.supportInput, A.tiebreakOutput),
    line("treatment classifier", FIXED_ROLES.treatmentClassifier, citations * A.snippetsPerCase, A.treatmentInput, A.treatmentOutput),
  ];
}

/** Cases whose case exists, so the model checks run (a fabricated citation stops at existence). */
const reachesModels = (c: CiteCheckCase) => c.category !== "fabricated";

/**
 * What a live run over `cases` would cost, from the token estimates above times the listed prices.
 * Assumes the worst plausible path: the tie-breaker runs on every case the auditor would not call
 * supported (unsupported propositions) plus one case in five; treatment classifies ten snippets for
 * every case that reaches it.
 */
export function estimateLiveCost(cases: readonly CiteCheckCase[]): CostEstimate {
  const reaching = cases.filter(reachesModels);
  const tiebreaks = reaching.filter((c) => c.category === "unsupported_proposition").length + Math.ceil(reaching.length / 5);
  const breakdown = checkLines(reaching.length, tiebreaks);
  return {
    usd: breakdown.reduce((sum, l) => sum + l.usd, 0),
    breakdown,
    courtListenerRequests: cases.length + reaching.length * 2,
  };
}

/**
 * One live check of a document with `citations` case citations, every one found (so every one reaches the
 * model checks). Quick mode asks the tie-breaker only when the auditor does not call a claim supported; the
 * estimate assumes half do not. Thorough mode asks it on every claim.
 */
export function estimateCheckCost(citations: number, mode: "quick" | "thorough"): CostEstimate {
  const tiebreaks = mode === "thorough" ? citations : Math.ceil(citations / 2);
  const breakdown = checkLines(citations, tiebreaks);
  return { usd: breakdown.reduce((sum, l) => sum + l.usd, 0), breakdown, courtListenerRequests: citations * 3 };
}

/** CourtListener's default allowance is 125 general-API requests a day. */
export const DEFAULT_LIVE_COURTLISTENER_BUDGET = 100;

/**
 * A live run starts only when the owner has approved it in chat (EVALS_LIVE_CONFIRMED=yes, set only then), a
 * spend cap is set (SPECTOR_SPEND_CAP_USD), and the estimate fits in what remains under the cap (or under
 * EVALS_LIVE_BUDGET_USD, a lower per-run budget, when set) and in the CourtListener allowance
 * (EVALS_LIVE_COURTLISTENER_BUDGET, default 100 requests). The ledger enforces the cap call by call regardless.
 */
export function liveRunAllowed(
  cases: readonly CiteCheckCase[],
  env: Record<string, string | undefined>,
  spend: Pick<SpendStatus, "capUsd" | "remainingUsd">,
): { ok: boolean; estimate: CostEstimate; budgetUsd: number; reasons: string[] } {
  const estimate = estimateLiveCost(cases);
  const reasons: string[] = [];
  const runBudgetText = env.EVALS_LIVE_BUDGET_USD?.trim();
  const runBudget = runBudgetText ? Number(runBudgetText) : Infinity;
  const budgetUsd = Math.min(runBudget, spend.remainingUsd);
  const clBudget = Number(env.EVALS_LIVE_COURTLISTENER_BUDGET?.trim() || DEFAULT_LIVE_COURTLISTENER_BUDGET);
  if (env.EVALS_LIVE_CONFIRMED !== "yes") {
    reasons.push('EVALS_LIVE_CONFIRMED is not "yes". A live run needs the owner\'s approval in chat first.');
  }
  if (spend.capUsd === null) {
    reasons.push("SPECTOR_SPEND_CAP_USD is not set to a positive number of dollars. See docs/runbooks/paid-runs.md.");
  } else if (!(runBudget > 0)) {
    reasons.push("EVALS_LIVE_BUDGET_USD must be a positive number of dollars.");
  } else if (estimate.usd > budgetUsd) {
    reasons.push(`The estimate ($${estimate.usd.toFixed(2)}) is over what remains ($${budgetUsd.toFixed(2)}).`);
  }
  if (!Number.isFinite(clBudget) || estimate.courtListenerRequests > clBudget) {
    reasons.push(
      `The run would make about ${estimate.courtListenerRequests} CourtListener requests, over the allowance of ${clBudget}. Use --sample N.`,
    );
  }
  return { ok: reasons.length === 0, estimate, budgetUsd, reasons };
}

/** The estimated cost of one more case (the plan's estimate divided over its cases). */
export function perCaseEstimate(cases: readonly CiteCheckCase[]): number {
  return cases.length === 0 ? 0 : estimateLiveCost(cases).usd / cases.length;
}

/**
 * Asked before each case: a reason to stop when what remains under the cap is less than one more case is
 * expected to cost. The ledger is the hard stop; this only stops between cases instead of inside one.
 */
export function spendStopBefore(status: () => Pick<SpendStatus, "remainingUsd">, nextCaseUsd: number): () => string | null {
  return () => {
    const { remainingUsd } = status();
    if (remainingUsd >= nextCaseUsd) return null;
    return `stopped at the spend cap: $${remainingUsd.toFixed(2)} remains, less than one more case (about $${nextCaseUsd.toFixed(2)})`;
  };
}
