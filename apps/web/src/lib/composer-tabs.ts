import type { ChatFocus, RunMode, StrategySide, StrategyStage } from "@spector/core";

/**
 * The tabs on the composer: what Send does with what is typed. Ask is a plain question; Research and Strategy ask
 * for their own kind of answer (`ChatFocus`) and start at Thorough; Citations runs a cite check. Pure, so it can be
 * tested. Shown to a signed-in member only: a visitor runs checks, with no tabs.
 */
export type ComposerTab = "ask" | "research" | "strategy" | "citations";

export interface ComposerTabInfo {
  id: ComposerTab;
  label: string;
  /** What comes back, in a few words: the line at the top of the box on the first screen. */
  description: string;
  placeholder: string;
  /** The send button's words. */
  send: string;
}

export const COMPOSER_TABS: readonly ComposerTabInfo[] = [
  {
    id: "ask",
    label: "Ask",
    description: "A quick answer from your matters and the law",
    placeholder: "Ask anything about your matters, clients or the law…",
    send: "Send",
  },
  {
    id: "research",
    label: "Research",
    description: "The rule, what cuts against it and what to check",
    placeholder: "What should Spector research? For example: is a 2-year non-solicit enforceable?",
    send: "Start research",
  },
  {
    id: "strategy",
    label: "Strategy",
    description: "Options, risks and next moves",
    placeholder: "Describe the matter and the outcome you want…",
    send: "Build strategy",
  },
  {
    id: "citations",
    label: "Citations",
    description: "Check every cite in a brief",
    placeholder: "Drop a brief or paste the citations to check…",
    send: "Check citations",
  },
];

export const tabInfo = (tab: ComposerTab): ComposerTabInfo => COMPOSER_TABS.find((t) => t.id === tab)!;

/** What the tabs remember while the page is open: the chosen options, and how deep Research and Strategy go. */
export interface TabOptions {
  deepMode: RunMode;
  jurisdiction: string | null;
  side: StrategySide | null;
  stage: StrategyStage | null;
}

export const INITIAL_TAB_OPTIONS: TabOptions = { deepMode: "thorough", jurisdiction: null, side: null, stage: null };

/** Research and Strategy keep their own depth, so a remembered Quick never makes a research answer shallow. */
export const isDeepTab = (tab: ComposerTab): boolean => tab === "research" || tab === "strategy";

/** What a question sent from this tab asks for; null for a plain question. */
export function focusOf(tab: ComposerTab, o: TabOptions): ChatFocus | null {
  if (tab === "research") return { kind: "research", jurisdiction: o.jurisdiction };
  if (tab === "strategy") return { kind: "strategy", side: o.side, stage: o.stage };
  return null;
}
