import { z } from "zod";

/**
 * PUBLIC catalog of Specter-branded models (PLAN.md §3.8). Safe for the browser.
 *
 * This file must never mention an underlying provider or provider model.
 * The mapping from a Specter model to provider models lives server-side in @specter/brain.
 * A test enforces this.
 */
export const SPECTER_MODEL_IDS = ["auto", "lyxe", "fyse", "sylis", "anton-3"] as const;
export const SpecterModelId = z.enum(SPECTER_MODEL_IDS);
export type SpecterModelId = z.infer<typeof SpecterModelId>;

export type PlanTier = "free" | "pro";

export interface SpecterModelDescriptor {
  id: SpecterModelId;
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

export const SPECTER_MODELS: Readonly<Record<SpecterModelId, SpecterModelDescriptor>> = {
  auto: {
    id: "auto",
    name: "Auto",
    tagline: "Specter picks the right model for each question",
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

export const DEFAULT_SPECTER_MODEL: SpecterModelId = "auto";

/** Every model runs the same verification; the picker changes speed and depth, never safety. */
export const VERIFICATION_NOTICE =
  "Every Specter model runs the same citation verification. Models differ in speed and depth, never in safety.";
