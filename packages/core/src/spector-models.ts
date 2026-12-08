import { z } from "zod";

/**
 * PUBLIC catalog of Spector-branded models (PLAN.md §3.8). Safe for the browser.
 *
 * This file must never mention an underlying provider or provider model.
 * The mapping from a Spector model to provider models lives server-side in @spector/brain.
 * A test enforces this.
 *
 * LEGACY for the UI: the app shows run modes ("Quick", "Thorough"; see modes.ts), not these names. The ids stay
 * as internal identifiers (brain profiles, evals) and the descriptors serve the old picker until it is removed.
 * Nothing here is UI-facing in the new copy.
 */
export const SPECTOR_MODEL_IDS = ["auto", "lyxe", "fyse", "sylis", "anton-3"] as const;
export const SpectorModelId = z.enum(SPECTOR_MODEL_IDS);
export type SpectorModelId = z.infer<typeof SpectorModelId>;

export type PlanTier = "free" | "pro";

export interface SpectorModelDescriptor {
  id: SpectorModelId;
  name: string;
  tagline: string;
  bestFor: string[];
  /** Relative speed and rigor, 1–4, for the picker UI. */
  speed: 1 | 2 | 3 | 4;
  rigor: 1 | 2 | 3 | 4;
  /** Lowest plan that can use it. */
  minTier: PlanTier;
  /** Metered even on paid plans. */
  metered: boolean;
}

export const SPECTOR_MODELS: Readonly<Record<SpectorModelId, SpectorModelDescriptor>> = {
  auto: {
    id: "auto",
    name: "Auto",
    tagline: "Spector picks the right model for each question",
    bestFor: ["Everything — the default"],
    speed: 3,
    rigor: 3,
    minTier: "free",
    metered: false,
  },
  lyxe: {
    id: "lyxe",
    name: "Lyxe",
    tagline: "Fast answers",
    bestFor: ["Quick questions", "Definitions", "Flashcards"],
    speed: 4,
    rigor: 1,
    minTier: "free",
    metered: false,
  },
  fyse: {
    id: "fyse",
    name: "Fyse",
    tagline: "Everyday legal work",
    bestFor: ["Case briefs", "Explanations", "Tutoring"],
    speed: 3,
    rigor: 2,
    minTier: "free",
    metered: true,
  },
  sylis: {
    id: "sylis",
    name: "Sylis",
    tagline: "Deep research and drafting",
    bestFor: ["Research memos", "Drafting", "Argument testing"],
    speed: 2,
    rigor: 3,
    minTier: "pro",
    metered: false,
  },
  "anton-3": {
    id: "anton-3",
    name: "Anton 3",
    tagline: "Maximum rigor for high-stakes work",
    bestFor: ["Anything you will file", "High-stakes questions"],
    speed: 1,
    rigor: 4,
    minTier: "pro",
    metered: true,
  },
};

export const DEFAULT_SPECTOR_MODEL: SpectorModelId = "auto";

/** Every model runs the same verification; the picker changes speed and depth, never safety. */
export const VERIFICATION_NOTICE =
  "Every Spector model runs the same citation verification. Models differ in speed and depth, never in safety.";
