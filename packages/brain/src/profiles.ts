import type { RunMode, SpectorModelId } from "@spector/core";

/**
 * SERVER-ONLY mapping from Spector models to provider models (PLAN.md §3.3, §3.8).
 * Nothing in this file may be sent to the browser.
 */

export type Provider = "anthropic" | "google";
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface ModelBinding {
  provider: Provider;
  /** Provider model id, or an env var reference resolved at call time (Gemini ids change often). */
  model: string;
  effort: Effort;
}

/** Provider model ids. Change these only with an eval run (PLAN.md §3.7). */
export const PROVIDER_MODELS = {
  opus: "claude-opus-5-5",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
  /** Resolved from GEMINI_AUDITOR_MODEL at call time; see providers/gemini.ts. */
  geminiAuditor: "env:GEMINI_AUDITOR_MODEL",
} as const;

/** Price of one model in US dollars per million tokens. */
export interface ModelPrice {
  /** What the spend ledger records for this model: a tier name, never a provider model id. */
  ledgerKey: "top" | "mid" | "small" | "auditor";
  inputPerMTok: number;
  outputPerMTok: number;
}

/**
 * Prices beside the models they belong to, keyed like PROVIDER_MODELS, so a model added there without a price
 * fails to typecheck. Owner-supplied (2026-12-06). Thinking is billed as output on both providers.
 */
export const MODEL_PRICES = {
  opus: { ledgerKey: "top", inputPerMTok: 4, outputPerMTok: 20 },
  sonnet: { ledgerKey: "mid", inputPerMTok: 2, outputPerMTok: 10 },
  haiku: { ledgerKey: "small", inputPerMTok: 0.1, outputPerMTok: 0.5 },
  geminiAuditor: { ledgerKey: "auditor", inputPerMTok: 3, outputPerMTok: 15 },
} as const satisfies Record<keyof typeof PROVIDER_MODELS, ModelPrice>;

/** Cache reads at 10% of the input price, cache writes (5-minute ephemeral cache) at 125%. */
export const CACHE_READ_PRICE_FACTOR = 0.1;
export const CACHE_WRITE_PRICE_FACTOR = 1.25;
/** What the provider's web search tool charges for one search, beside the tokens its results add ($10 per 1,000). */
export const WEB_SEARCH_USD_PER_REQUEST = 0.01;

/**
 * Resolved GEMINI_AUDITOR_MODEL ids the auditor price above was quoted for. The price is keyed on the env
 * reference, so any other id (a pricier model, a long-context tier) is charged at the highest listed price
 * until its id is added here. Empty until the owner confirms the deployed id.
 */
export const AUDITOR_PRICED_IDS: readonly string[] = [];

/** The listed price of a binding's model (a PROVIDER_MODELS value), for estimates; null when it has none. */
export function listedPriceForModel(model: string): ModelPrice | null {
  const key = (Object.keys(PROVIDER_MODELS) as Array<keyof typeof PROVIDER_MODELS>).find((k) => PROVIDER_MODELS[k] === model);
  return key ? MODEL_PRICES[key] : null;
}

/**
 * The price of a binding's model (a PROVIDER_MODELS value), or null: a model with no price must never run.
 * For a model named by an env reference, `resolvedId` is the id it resolved to: unless it is in `pricedIds`,
 * it is charged at the highest listed price (under its own ledger key; the id itself is never recorded).
 */
export function priceForModel(
  model: string,
  resolvedId?: string,
  pricedIds: readonly string[] = AUDITOR_PRICED_IDS,
): ModelPrice | null {
  const price = listedPriceForModel(model);
  if (!price) return null;
  if (!model.startsWith("env:") || (resolvedId !== undefined && pricedIds.includes(resolvedId))) return price;
  const top = highestModelPrice();
  return { ledgerKey: price.ledgerKey, inputPerMTok: top.inputPerMTok, outputPerMTok: top.outputPerMTok };
}

/**
 * The price of a model a provider reports having served (a canonical id, possibly dated), or null. Used for
 * server-side fallback attempts, whose model the request did not name.
 */
export function priceForServedModel(served: string): ModelPrice | null {
  const exact = served.startsWith("env:") ? null : listedPriceForModel(served);
  if (exact) return exact;
  const key = (Object.keys(PROVIDER_MODELS) as Array<keyof typeof PROVIDER_MODELS>).find((k) => {
    const id: string = PROVIDER_MODELS[k];
    return !id.startsWith("env:") && served.startsWith(`${id}-`);
  });
  return key ? MODEL_PRICES[key] : null;
}

/** The most expensive listed price: what an unknown served model is charged at, so it can't count as cheap. */
export function highestModelPrice(): ModelPrice {
  return Object.values(MODEL_PRICES).reduce<ModelPrice>(
    (a, b) => (b.inputPerMTok + b.outputPerMTok > a.inputPerMTok + a.outputPerMTok ? b : a),
    MODEL_PRICES.haiku,
  );
}

/**
 * The second-family auditor binding (Gemini, its id from GEMINI_AUDITOR_MODEL): the auditor until 2026-12-08, kept
 * so it can be switched back by binding `FIXED_ROLES.auditor` to it (and requiring its keys again, see
 * `AUDITOR_ENV_KEYS`). Different training, different mistakes.
 */
export const GEMINI_AUDITOR = { provider: "google", model: PROVIDER_MODELS.geminiAuditor, effort: "high" } as const satisfies ModelBinding;

/** Roles that are fixed for every Spector model. Users can never pick a weaker verifier. */
export const FIXED_ROLES = {
  router: { provider: "anthropic", model: PROVIDER_MODELS.haiku, effort: "low" },
  extractor: { provider: "anthropic", model: PROVIDER_MODELS.haiku, effort: "low" },
  /**
   * The support auditor: Sonnet at high effort (owner, 2026-12-08: the second family's account had no credit, so
   * the auditor runs on the org's Claude account; GEMINI_AUDITOR is kept to switch back). A different model from
   * the tie-breaker (Opus) always, and from the composer on every profile but the Quick one, whose composer is
   * Sonnet at low effort. Priced and ledgered as Sonnet ("mid").
   */
  auditor: { provider: "anthropic", model: PROVIDER_MODELS.sonnet, effort: "high" },
  /**
   * The tie-breaker: the top model at high effort. It ran at "max" until 2026-12-27, when production's work log
   * showed it firing on 55 of 58 audits and taking 10 to 118 seconds each; "max" is for measuring a ceiling, and
   * the live unsupported-proposition eval was rerun at "high" (see packages/evals/runs).
   */
  tiebreaker: { provider: "anthropic", model: PROVIDER_MODELS.opus, effort: "high" },
  /**
   * Reads one passage code flagged in a later opinion and labels it negative, caution or neutral for the cited
   * case, quoting the words it relied on (PLAN.md §3.3, treatment classification on Sonnet). Sonnet takes
   * server-side refusal fallbacks; the small model has none.
   */
  treatmentPassage: { provider: "anthropic", model: PROVIDER_MODELS.sonnet, effort: "medium" },
  /**
   * Transcribes one scanned page of a matter's record (track D OCR, owner decision 2026-12-13: Claude vision only).
   * Sonnet at low effort: transcription needs sight, not long reasoning. Its gate is the unreadable-page eval
   * (packages/evals, case-review.pages); a live run needs the owner's yes.
   */
  pageReader: { provider: "anthropic", model: PROVIDER_MODELS.sonnet, effort: "low" },
} as const satisfies Record<string, ModelBinding>;

/**
 * TEST RUNS ONLY. With SPECTOR_AUDITOR_STAND_IN=same-family the auditor role runs on this binding instead of its
 * fixed binding (the second model family until 2026-12-08; now the same model, so the switch changes nothing),
 * so a live test can run without the second family's key. It is a different model from the
 * tie-breaker, but the same family: it loses "different training, different mistakes", so results under it
 * describe a test configuration, never the product. Refused in production.
 */
export const AUDITOR_STAND_IN = { provider: "anthropic", model: PROVIDER_MODELS.sonnet, effort: "high" } as const satisfies ModelBinding;

export function auditorStandInEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const value = env.SPECTOR_AUDITOR_STAND_IN?.trim();
  if (!value) return false;
  if (value !== "same-family") throw new Error('SPECTOR_AUDITOR_STAND_IN accepts only "same-family".');
  if (env.NODE_ENV === "production" || env.VERCEL) {
    throw new Error("SPECTOR_AUDITOR_STAND_IN is for test runs only and is refused in production.");
  }
  return true;
}

/**
 * The settings the auditor's provider needs besides ANTHROPIC_API_KEY: none while it runs on Claude, the second
 * family's key and model id when it is bound to GEMINI_AUDITOR.
 */
export const AUDITOR_ENV_KEYS: readonly string[] =
  (FIXED_ROLES.auditor as ModelBinding).provider === "google" ? ["GEMINI_API_KEY", "GEMINI_AUDITOR_MODEL"] : [];

/** The binding the auditor role's calls are sent on: its fixed binding, or the test stand-in. */
export function auditorBinding(env: Record<string, string | undefined> = process.env): ModelBinding {
  return auditorStandInEnabled(env) ? AUDITOR_STAND_IN : FIXED_ROLES.auditor;
}

export type Depth = "quick" | "standard" | "deep" | "deep_plus";

export interface BrainProfile {
  id: Exclude<SpectorModelId, "auto">;
  depth: Depth;
  /** Writes the answer (and plans/critiques at deep depths). */
  composer: ModelBinding;
  /**
   * The composer's output budget per answer. Thinking counts against it, so it is far larger than an answer
   * needs, and larger where the effort is higher. Not a model or effort change.
   */
  composerMaxTokens: number;
  planner: ModelBinding | null;
  opposingCounsel: ModelBinding | null;
  /** Adversarial passes after composing. */
  opposingCounselPasses: 0 | 1 | 2;
  /** Independent drafts compared for consistency before verification. */
  draftsForConsistency: 1 | 3;
  /** Run the tie-breaker on every disputed claim (otherwise only on auditor disagreement). */
  tiebreakEveryDisputedClaim: boolean;
  /** Repair rounds before an unsupported claim is removed (PLAN.md §3.4 rule 4). */
  maxRepairRounds: 2;
}

const opus = (effort: Effort): ModelBinding => ({ provider: "anthropic", model: PROVIDER_MODELS.opus, effort });

export const BRAIN_PROFILES: Readonly<Record<BrainProfile["id"], BrainProfile>> = {
  lyxe: {
    id: "lyxe",
    depth: "quick",
    composer: { provider: "anthropic", model: PROVIDER_MODELS.sonnet, effort: "low" },
    composerMaxTokens: 16_000,
    planner: null,
    opposingCounsel: null,
    opposingCounselPasses: 0,
    draftsForConsistency: 1,
    tiebreakEveryDisputedClaim: false,
    maxRepairRounds: 2,
  },
  fyse: {
    id: "fyse",
    depth: "standard",
    composer: opus("medium"),
    composerMaxTokens: 16_000,
    planner: opus("medium"),
    opposingCounsel: null,
    opposingCounselPasses: 0,
    draftsForConsistency: 1,
    tiebreakEveryDisputedClaim: false,
    maxRepairRounds: 2,
  },
  sylis: {
    id: "sylis",
    depth: "deep",
    composer: opus("xhigh"),
    composerMaxTokens: 32_000,
    planner: opus("high"),
    opposingCounsel: opus("high"),
    opposingCounselPasses: 1,
    draftsForConsistency: 1,
    tiebreakEveryDisputedClaim: false,
    maxRepairRounds: 2,
  },
  "anton-3": {
    id: "anton-3",
    depth: "deep_plus",
    // Not "max": at the top effort the answer's thinking spent the whole 32,000-token budget, or ran past the
    // request's 300 seconds, and Research returned nothing (production, 2026-12-24).
    composer: opus("xhigh"),
    composerMaxTokens: 32_000,
    planner: opus("xhigh"),
    opposingCounsel: opus("xhigh"),
    opposingCounselPasses: 2,
    draftsForConsistency: 3,
    tiebreakEveryDisputedClaim: true,
    maxRepairRounds: 2,
  },
};

/** Complexity signal from the router; "auto" maps it to a profile. Auto never picks Anton 3 (metered). */
export type Complexity = "simple" | "moderate" | "complex";

export function resolveProfile(model: SpectorModelId, complexity: Complexity = "moderate"): BrainProfile {
  if (model !== "auto") return BRAIN_PROFILES[model];
  if (complexity === "simple") return BRAIN_PROFILES.lyxe;
  if (complexity === "complex") return BRAIN_PROFILES.sylis;
  return BRAIN_PROFILES.fyse;
}

/**
 * The profile each run mode runs. Quick is the quick-depth profile, Lyxe: its answers (the composer and the general
 * answer) are written on the mid model at low effort (owner, 2026-12-08). Until then Quick was wired to "auto" with
 * no complexity signal, which resolves to Fyse, so Quick's answers ran on the top model, against PLAN.md §3.3's
 * table. Thorough is the profile that runs the tie-breaker on every disputed claim (`tiebreakEveryDisputedClaim`),
 * the second opinion on every citation: Anton 3. The router, the auditor and the tie-breaker are fixed roles
 * (FIXED_ROLES), the same on every profile.
 */
const MODE_PROFILES: Readonly<Record<RunMode, BrainProfile["id"]>> = {
  quick: "lyxe",
  thorough: "anton-3",
};

export function profileForMode(mode: RunMode): BrainProfile["id"] {
  return MODE_PROFILES[mode];
}
