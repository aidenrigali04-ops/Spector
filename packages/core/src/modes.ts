import { z } from "zod";
import type { SpectorModelId } from "./spector-models";

/**
 * How deep a cite check goes. The user sees "Quick" and "Thorough", never a model name.
 * Which engine profile each mode runs lives server-side in @spector/brain (`profileForMode`):
 * this file is browser-safe and must not know about profiles or providers.
 */
export const RunMode = z.enum(["quick", "thorough"]);
export type RunMode = z.infer<typeof RunMode>;

export const DEFAULT_RUN_MODE: RunMode = "quick";

export const MODE_LABELS: Readonly<Record<RunMode, string>> = { quick: "Quick", thorough: "Thorough" };

export const MODE_HINTS: Readonly<Record<RunMode, string>> = {
  quick: "Checks every citation",
  thorough: "Adds a second opinion on every citation",
};

/** Shown with every finished run and every place a treatment result appears. */
export const NOT_A_CITATOR =
  "Spector is not a citator. It looks for signs a case was overruled or questioned, and it can miss them.";

/**
 * The mode an older client asked for with a Spector model id (kept for one release): the deepest model
 * is thorough, every other id is quick.
 */
export function modeFromSpectorModel(id: SpectorModelId): RunMode {
  return id === "anton-3" ? "thorough" : "quick";
}
