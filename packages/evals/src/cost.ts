import {
  auditorBinding,
  FIXED_ROLES,
  highestModelPrice,
  listedPriceForModel,
  priceForModel,
  type ModelBinding,
  type SpendStatus,
} from "@spector/brain";
import type { CiteCheckCase } from "./schema";

/**
 * Two scenarios, neither a promise. Cache discounts are ignored in both (all input at full price); thinking
 * counts as output.
 * - low: the expected case. Support reads ~25,000 tokens (opinion + prompt); the auditor is priced at its
 *   listed price; the tie-breaker runs on every unsupported proposition plus one case in five (quick check:
 *   half the citations).
 * - high: opinions about 4 times longer (~100,000 tokens, the 400,000-character cap), outputs near max_tokens,
 *   the auditor priced as the ledger prices an unlisted id (the highest listed price), and the auditor calling
 *   nothing supported, so the tie-breaker runs on every case that reaches the models.
 * The high estimate is not an upper bound: it leaves out denser text, thinking up to the ledger's reservation,
 * server-side fallback attempts and briefs with several citations. The spend ledger's cap is what limits spend,
 * and a run stops partway if the cap is reached; the preflight asks for $5 of headroom (MIN_HEADROOM_USD).
 */
export const SCENARIOS = {
  low: {
    supportInput: 25_000,
    auditorOutput: 6_000,
    tiebreakOutput: 12_000,
    treatmentInput: 1_500,
    treatmentOutput: 500,
    passagesPerCase: 2,
    tiebreakEveryCase: false,
    auditorAtListedPrice: true,
  },
  high: {
    supportInput: 100_000,
    auditorOutput: 12_000,
    tiebreakOutput: 16_000,
    treatmentInput: 3_000,
    treatmentOutput: 1_000,
    passagesPerCase: 8,
    tiebreakEveryCase: true,
    auditorAtListedPrice: false,
  },
} as const;
export type Scenario = keyof typeof SCENARIOS;

/**
 * Prices come from profiles.ts (MODEL_PRICES), the only place model ids and their prices live. An estimate for
 * a model with no price uses the highest listed price; the spend ledger refuses to run such a model at all.
 */
function priceOf(model: string, listed: boolean): { input: number; output: number; tier: string; note?: string } {
  const p = listed ? listedPriceForModel(model) : priceForModel(model);
  if (p) return { input: p.inputPerMTok, output: p.outputPerMTok, tier: p.ledgerKey };
  const top = highestModelPrice();
  return { input: top.inputPerMTok, output: top.outputPerMTok, tier: "unpriced", note: "no price listed, estimated at the highest" };
}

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
  /**
   * CourtListener requests the run would make: one lookup per case and, per case that reaches treatment, the
   * cluster, three searches and up to six later opinions' texts (TREATMENT_CL_REQUESTS).
   */
  courtListenerRequests: number;
}

function line(role: string, binding: ModelBinding, calls: number, inTok: number, outTok: number, listed = true): CostLine {
  const price = priceOf(binding.model, listed);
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
function checkLines(citations: number, tiebreaks: number, scenario: Scenario): CostLine[] {
  const A = SCENARIOS[scenario];
  return [
    line("support auditor", auditorBinding(), citations, A.supportInput, A.auditorOutput, A.auditorAtListedPrice),
    line("support tie-breaker", FIXED_ROLES.tiebreaker, tiebreaks, A.supportInput, A.tiebreakOutput),
    line("treatment classifier", FIXED_ROLES.treatmentPassage, citations * A.passagesPerCase, A.treatmentInput, A.treatmentOutput),
  ];
}

const total = (breakdown: CostLine[]) => breakdown.reduce((sum, l) => sum + l.usd, 0);

/** Cases whose case exists, so the model checks run (a fabricated citation stops at existence). */
const reachesModels = (c: CiteCheckCase) => c.category !== "fabricated";

/** What a live run over `cases` would cost under `scenario` (see SCENARIOS). */
export function estimateLiveCost(cases: readonly CiteCheckCase[], scenario: Scenario = "low"): CostEstimate {
  const reaching = cases.filter(reachesModels);
  const tiebreaks = SCENARIOS[scenario].tiebreakEveryCase
    ? reaching.length
    : Math.min(reaching.length, reaching.filter((c) => c.category === "unsupported_proposition").length + Math.ceil(reaching.length / 5));
  const breakdown = checkLines(reaching.length, tiebreaks, scenario);
  return { usd: total(breakdown), breakdown, courtListenerRequests: cases.length + reaching.length * TREATMENT_CL_REQUESTS };
}

/**
 * One live check of a document with `citations` case citations, every one found (so every one reaches the
 * model checks). Quick mode asks the tie-breaker only when the auditor does not call a claim supported (half in
 * the low scenario, all in the high one); thorough mode asks it on every claim.
 */
export function estimateCheckCost(citations: number, mode: "quick" | "thorough", scenario: Scenario = "low"): CostEstimate {
  const every = mode === "thorough" || SCENARIOS[scenario].tiebreakEveryCase;
  const breakdown = checkLines(citations, every ? citations : Math.ceil(citations / 2), scenario);
  return { usd: total(breakdown), breakdown, courtListenerRequests: citations * (1 + TREATMENT_CL_REQUESTS) };
}

/** The most CourtListener requests one case's treatment can make: the cluster, three searches, six texts. */
export const TREATMENT_CL_REQUESTS = 10;

/** CourtListener's default allowance is 125 general-API requests a day. */
export const DEFAULT_LIVE_COURTLISTENER_BUDGET = 100;

/**
 * A live run starts only when the owner has approved it in chat (EVALS_LIVE_CONFIRMED=yes, set only then), a
 * ledger exists, SPECTOR_SPEND_CAP_USD is set, and the low estimate fits in what remains under the effective cap (or under
 * EVALS_LIVE_BUDGET_USD, a lower per-run budget, when set) and in the CourtListener allowance
 * (EVALS_LIVE_COURTLISTENER_BUDGET, default 100 requests). The ledger enforces the cap call by call regardless.
 */
export function liveRunAllowed(
  cases: readonly CiteCheckCase[],
  env: Record<string, string | undefined>,
  spend: Pick<SpendStatus, "initialized" | "damaged" | "envCapUsd" | "capUsd" | "remainingUsd">,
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
  if (spend.damaged) {
    reasons.push(`${spend.damaged}. See docs/runbooks/paid-runs.md.`);
  } else if (!spend.initialized) {
    reasons.push("The spend ledger does not exist yet. The owner creates it: SPEND_RESET_CONFIRMED=yes pnpm spend:reset --cap <dollars>.");
  } else if (spend.envCapUsd === null) {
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
