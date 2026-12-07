import type { SpecterModelId } from "@specter/core";

/**
 * SERVER-ONLY mapping from Specter models to provider models (PLAN.md §3.3, §3.8).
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
  /** Bound to no feature yet: available for the hardest research once an evaluation shows it helps. */
  fable: "claude-fable-5-2",
  /** Resolved from GEMINI_AUDITOR_MODEL at call time; see providers/gemini.ts. */
  geminiAuditor: "env:GEMINI_AUDITOR_MODEL",
} as const;

/**
 * Models a server-side refusal fallback can hand a request to. They never serve a request first,
 * but the work log must price and name them when they finish one.
 */
const FALLBACK_TARGETS = {
  opus5: "claude-opus-5",
  opus48: "claude-opus-4-8",
  sonnet5: "claude-sonnet-5",
} as const;

/** USD per million tokens. Cache writes cost 1.25× input (5-minute cache) or 2× input (1-hour cache). */
export interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  /** A higher tier for long prompts: input, cache reads and cache writes together above `above` tokens. */
  longPrompt?: { above: number; input: number; output: number; cacheRead: number };
}

/**
 * List prices on the Claude API (first party), checked against Anthropic's pricing on 2026-12-06.
 * Claude through other platforms is priced by that platform.
 */
export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
  [PROVIDER_MODELS.opus]: { input: 4, output: 20, cacheRead: 0.2 },
  [PROVIDER_MODELS.sonnet]: { input: 2, output: 10, cacheRead: 0.1 },
  [PROVIDER_MODELS.haiku]: {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    longPrompt: { above: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05 },
  },
  [PROVIDER_MODELS.fable]: { input: 8, output: 40, cacheRead: 0.2 },
  [FALLBACK_TARGETS.opus5]: { input: 5, output: 25, cacheRead: 0.5 },
  [FALLBACK_TARGETS.opus48]: { input: 5, output: 25, cacheRead: 0.5 },
  [FALLBACK_TARGETS.sonnet5]: { input: 2, output: 10, cacheRead: 0.2 },
};

const MODEL_NAMES: Readonly<Record<string, string>> = {
  [PROVIDER_MODELS.opus]: "Claude Opus 5.5",
  [PROVIDER_MODELS.sonnet]: "Claude Sonnet 5.5",
  [PROVIDER_MODELS.haiku]: "Claude Haiku 5.5",
  [PROVIDER_MODELS.fable]: "Claude Fable 5.2",
  [FALLBACK_TARGETS.opus5]: "Claude Opus 5",
  [FALLBACK_TARGETS.opus48]: "Claude Opus 4.8",
  [FALLBACK_TARGETS.sonnet5]: "Claude Sonnet 5",
};

/**
 * A model's plain name for the AI work log, where partners need to know exactly which AI produced
 * a piece of work. Everyday screens show modes, not model names. Unknown ids come back unchanged.
 */
export function modelName(id: string): string {
  return MODEL_NAMES[id] ?? id;
}

/** Roles that are fixed for every Specter model. Users can never pick a weaker verifier. */
export const FIXED_ROLES = {
  router: { provider: "anthropic", model: PROVIDER_MODELS.haiku, effort: "low" },
  extractor: { provider: "anthropic", model: PROVIDER_MODELS.haiku, effort: "low" },
  /** Second model family on purpose: different training, different mistakes. */
  auditor: { provider: "google", model: PROVIDER_MODELS.geminiAuditor, effort: "high" },
  tiebreaker: { provider: "anthropic", model: PROVIDER_MODELS.opus, effort: "max" },
  /** Reads one search snippet at a time and labels it negative, neutral or unclear for the cited case. */
  treatmentClassifier: { provider: "anthropic", model: PROVIDER_MODELS.haiku, effort: "low" },
} as const satisfies Record<string, ModelBinding>;

export type Depth = "quick" | "standard" | "deep" | "deep_plus";

export interface BrainProfile {
  id: Exclude<SpecterModelId, "auto">;
  depth: Depth;
  /** Writes the answer (and plans/critiques at deep depths). */
  composer: ModelBinding;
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
    composer: opus("max"),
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

export function resolveProfile(model: SpecterModelId, complexity: Complexity = "moderate"): BrainProfile {
  if (model !== "auto") return BRAIN_PROFILES[model];
  if (complexity === "simple") return BRAIN_PROFILES.lyxe;
  if (complexity === "complex") return BRAIN_PROFILES.sylis;
  return BRAIN_PROFILES.fyse;
}
