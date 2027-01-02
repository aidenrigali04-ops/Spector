import { Answer, normalizeAnswer, SourceRef, type RunMode } from "@spector/core";
import { z } from "zod";
import { buildSystemLayers, type SystemLayer } from "../prompt";
import { BRAIN_PROFILES, profileForMode } from "../profiles";
import type { StructuredModel } from "../providers/types";
import { APP_HELP } from "./app-help";
import type { ConversationContext } from "./contracts";
import { chatComposer } from "./general";
import { ANSWER_PLAYBOOK, answerUserTurn, preferencesLayer, todayIn, type Fix } from "./prompt";

export { ANSWER_PLAYBOOK, ANSWER_PROMPT_VERSION } from "./prompt";

/** The composer's system prompt: the shared layers, then the app help and the member's preferences. Never any document text. */
export function answerSystemLayers(ctx: ConversationContext, mode: RunMode): SystemLayer[] {
  return [
    ...buildSystemLayers({
      rolePlaybook: ANSWER_PLAYBOOK,
      evidence: "chat",
      spectorModel: profileForMode(mode),
      mode: "work",
      jurisdiction: ctx.jurisdiction,
    }),
    { name: "app_help", text: APP_HELP, cache: false },
    preferencesLayer(ctx.preferences),
  ];
}

/**
 * The answer as the composer writes it: the same as `Answer`, except a record quote's span is always null. Code sets
 * the span in grounding from the page text and never keeps the model's, so the model is never asked for one, and a
 * span it might write can't fail the turn on the span's bounds.
 */
const RecordSourceAsWritten = z.object({ kind: z.literal("record"), recordRef: z.string(), quote: z.string(), span: z.null() });
const OTHER_SOURCES = SourceRef.options.filter((o) => o.shape.kind.value !== "record");
const SourceAsWritten = z.discriminatedUnion("kind", [RecordSourceAsWritten, ...OTHER_SOURCES] as unknown as [
  typeof RecordSourceAsWritten,
  ...typeof OTHER_SOURCES,
]);
export const AnswerAsWritten = Answer.extend({
  why: z.array(z.object({ point: z.string(), source: SourceAsWritten })),
  missing: z.array(z.object({ flag: z.string(), severity: Answer.shape.missing.element.shape.severity, source: SourceAsWritten })),
});

/**
 * Writes the answer in the fixed order with the mode's composer. The result is normalized but not yet
 * grounded: the caller runs `enforceGrounding` on it. With `live`, the answer streams as it is written: its
 * JSON goes to `live.onText` piece by piece, and `live.onRestart` says the text so far is void.
 */
export async function composeAnswer(
  text: string,
  ctx: ConversationContext,
  mode: RunMode,
  model: StructuredModel,
  live: { onText: (delta: string) => void; onRestart: () => void } | null = null,
  /** The draft and what its checks found wrong, for the one rewrite. */
  fix?: { fix: Fix; signal: AbortSignal },
): Promise<Answer> {
  const profile = BRAIN_PROFILES[profileForMode(mode)];
  const { data } = await model.generate({
    // Shown as it is written: the answer's JSON streams to `live` (its bottom line is read out of it as it arrives).
    ...(live ? { stream: true, onText: live.onText, onRestart: live.onRestart } : {}),
    binding: chatComposer(profile.composer),
    system: answerSystemLayers(ctx, mode),
    user: answerUserTurn(text, ctx, todayIn(ctx.timezone), fix?.fix),
    ...(fix ? { signal: fix.signal } : {}),
    schema: AnswerAsWritten,
    maxTokens: profile.composerMaxTokens,
    context: { purpose: "compose" },
  });
  return normalizeAnswer(data);
}
