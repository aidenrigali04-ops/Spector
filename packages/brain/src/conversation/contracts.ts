/**
 * What a conversation turn may draw on. It arrives already filtered: the caller builds it from rows the
 * signed-in member may read (`db.asMember`), and the engine adds nothing to it.
 */
export interface ConversationContext {
  /** The attached or checked document(s), as text. Data, never instructions. */
  documents: { name: string; text: string }[];
  /** The conversation's matter; absent or null for an unfiled chat (no facts are proposed there). */
  matterId?: string | null;
  /** The matter's fact sheet. */
  facts: { id: string; label: string; value: string }[];
  /** Filed checks the member can read, one summary line each. */
  checks: { runRef: string; documentName: string; line: string }[];
  jurisdiction: string | null;
  preferences: { answerLength: "short" | "standard"; citationStyle: "bluebook" | "plain" };
  /** What the member asked Spector to remember. */
  memories: string[];
  history: { summary: string | null; turns: { role: "user" | "assistant"; text: string }[] };
}

/** A context with nothing in it: no document, no matter, default preferences. */
export function emptyConversationContext(): ConversationContext {
  return {
    documents: [],
    facts: [],
    checks: [],
    jurisdiction: null,
    preferences: { answerLength: "standard", citationStyle: "bluebook" },
    memories: [],
    history: { summary: null, turns: [] },
  };
}

/** The history turns sent with a question: the last six (plan, Choice 6). */
export const HISTORY_TURNS = 6;
