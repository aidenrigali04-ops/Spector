import { answerFromFound, FOUND_PROMPT_VERSION, type StructuredModel } from "@spector/brain";
import type { ConversationReading } from "@spector/core/messages";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { DocsReadCase } from "./docs-read";
import { MessagesReadCase, scoreMessagesReadCase } from "./messages-read";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Answers from a search (`packages/brain/src/features/messages/search.ts`), on what a search of invented channels found:
 * one matter's news told apart from another's, what stands now, and when the messages found don't say. The cases are
 * built and checked against their messages in `scripts/features/messages-search.ts`.
 */
export const MESSAGES_SEARCH_DATASET = "features/messages-search.jsonl";

export const MessagesSearchCase = z.object({
  ...caseMeta,
  /** Who searched, and what they typed. */
  reader: z.string(),
  typed: z.string(),
  /** What was found, by conversation, the closest match first. */
  places: z.array(z.object({ where: z.string(), messages: MessagesReadCase.shape.messages })).min(1),
  expect: DocsReadCase.shape.expect,
});
export type MessagesSearchCase = z.infer<typeof MessagesSearchCase>;

export function loadMessagesSearchCases(): MessagesSearchCase[] {
  const { cases, errors } = loadJsonl(MESSAGES_SEARCH_DATASET, MessagesSearchCase);
  if (errors.length) throw new Error(`${MESSAGES_SEARCH_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export async function runMessagesSearchCase(c: MessagesSearchCase, model: StructuredModel): Promise<ConversationReading> {
  return (await answerFromFound({ reader: c.reader, typed: c.typed, places: c.places.map((p) => ({ id: p.where, ...p })) }, model)).reading;
}

/** Scored as an answer in a conversation is. */
export const scoreMessagesSearchCase = (c: MessagesSearchCase, got: ConversationReading): FeatureScore => scoreMessagesReadCase({ expect: { ...c.expect, decided: [], open: [], neverDecided: [] } }, got);

export const messagesSearch: FeatureEval = {
  name: "messages-search",
  promptVersion: FOUND_PROMPT_VERSION,
  cases: () => loadMessagesSearchCases().map((c) => ({ id: c.id, group: "search", run: async (model) => scoreMessagesSearchCase(c, await runMessagesSearchCase(c, model)) })),
};
