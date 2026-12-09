import type { StructuredModel, StructuredRequest, StructuredResult } from "../providers/types";
import { emptyConversationContext, type ConversationContext } from "./contracts";

/** Test helpers for the conversation engine. Not exported from the package. */

export function context(over: Partial<ConversationContext> = {}): ConversationContext {
  return { ...emptyConversationContext(), ...over };
}

/**
 * A matter with one fact: something to read, so a case-law question stays on the composed, sourced path
 * (`guardRoute` sends one with nothing to read to the general answer).
 */
export function matterContext(over: Partial<ConversationContext> = {}): ConversationContext {
  return context({ facts: [{ id: "fact-1", label: "Client", value: "Acme Corp." }], ...over });
}

/** A model that answers every request with `reply(req)` and keeps each request. */
export function recordingModel(reply: (req: StructuredRequest<unknown>) => unknown) {
  const requests: StructuredRequest<unknown>[] = [];
  const model: StructuredModel = {
    async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
      requests.push(req as StructuredRequest<unknown>);
      const data = reply(req as StructuredRequest<unknown>);
      return { data: req.schema.parse(data), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
    },
  };
  return { model, requests };
}
