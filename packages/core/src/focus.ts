import { z } from "zod";
import { US_STATES } from "./firm/profile";

/**
 * What a question is for, when it is more than a plain one: the composer's Research and Strategy tabs. A plain
 * question has none. Every value is a fixed choice, never typed text, so the engine can put it in its own words.
 * Browser-safe.
 */

/** Where Research looks first: US federal law, or a state or territory's. */
export const RESEARCH_JURISDICTIONS: readonly string[] = ["US federal", ...US_STATES.map((s) => s.name)];

export const StrategySide = z.enum(["plaintiff", "defendant"]);
export type StrategySide = z.infer<typeof StrategySide>;
export const STRATEGY_SIDE_LABELS: Readonly<Record<StrategySide, string>> = {
  plaintiff: "Plaintiff",
  defendant: "Defendant",
};

export const StrategyStage = z.enum(["before_filing", "pleadings", "discovery", "pre_trial", "trial", "appeal"]);
export type StrategyStage = z.infer<typeof StrategyStage>;
export const STRATEGY_STAGE_LABELS: Readonly<Record<StrategyStage, string>> = {
  before_filing: "Before filing",
  pleadings: "Pleadings",
  discovery: "Discovery",
  pre_trial: "Pre-trial",
  trial: "Trial",
  appeal: "Appeal",
};

export const ChatFocus = z.discriminatedUnion("kind", [
  /** `jurisdiction` null: the matter's, else the member's default, as for any question. */
  z
    .object({
      kind: z.literal("research"),
      jurisdiction: z.string().refine((j) => RESEARCH_JURISDICTIONS.includes(j)).nullable(),
    })
    .strict(),
  z.object({ kind: z.literal("strategy"), side: StrategySide.nullable(), stage: StrategyStage.nullable() }).strict(),
]);
export type ChatFocus = z.infer<typeof ChatFocus>;
