import { Answer, normalizeAnswer, type RunMode } from "@spector/core";
import { buildSystemLayers, type SystemLayer } from "../prompt";
import { BRAIN_PROFILES, profileForMode } from "../profiles";
import type { StructuredModel } from "../providers/types";
import { APP_HELP } from "./app-help";
import type { ConversationContext } from "./contracts";
import { ANSWER_PLAYBOOK, answerUserTurn, preferencesLayer, todayIn } from "./prompt";

export { ANSWER_PLAYBOOK, ANSWER_PROMPT_VERSION } from "./prompt";

/** Output budget per answer. Thinking counts against it, so it is far larger than the answer needs. */
export const ANSWER_MAX_TOKENS = 16_000;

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
 * Writes the answer in the fixed order with the mode's composer. The result is normalized but not yet
 * grounded: the caller runs `enforceGrounding` on it.
 */
export async function composeAnswer(
  text: string,
  ctx: ConversationContext,
  mode: RunMode,
  model: StructuredModel,
): Promise<Answer> {
  const { data } = await model.generate({
    binding: BRAIN_PROFILES[profileForMode(mode)].composer,
    system: answerSystemLayers(ctx, mode),
    user: answerUserTurn(text, ctx, todayIn(ctx.timezone)),
    schema: Answer,
    maxTokens: ANSWER_MAX_TOKENS,
    context: { purpose: "compose" },
  });
  return normalizeAnswer(data);
}
