import type { ChatFocus, RunMode, StrategySide, StrategyStage } from "@spector/core";

/**
 * How what is typed is sent. Ask is a plain question; Research and Strategy ask for their own kind of answer
 * (`ChatFocus`) and start at Thorough; Citations runs a cite check. A member's box takes it from the words
 * (lib/smart/functions.ts, `tabOf`); a visitor's only checks. Pure, so it can be tested.
 */
export type ComposerTab = "ask" | "research" | "strategy" | "citations";

/** What is remembered while the page is open: the chosen options, and how deep Research and Strategy go. */
export interface TabOptions {
  deepMode: RunMode;
  jurisdiction: string | null;
  side: StrategySide | null;
  stage: StrategyStage | null;
}

export const INITIAL_TAB_OPTIONS: TabOptions = { deepMode: "thorough", jurisdiction: null, side: null, stage: null };

/** Research and Strategy keep their own depth, so a remembered Quick never makes a research answer shallow. */
export const isDeepTab = (tab: ComposerTab): boolean => tab === "research" || tab === "strategy";

/** What a question sent this way asks for; null for a plain question. */
export function focusOf(tab: ComposerTab, o: TabOptions): ChatFocus | null {
  if (tab === "research") return { kind: "research", jurisdiction: o.jurisdiction };
  if (tab === "strategy") return { kind: "strategy", side: o.side, stage: o.stage };
  return null;
}
