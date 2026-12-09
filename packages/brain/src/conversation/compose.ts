import { Answer, normalizeAnswer, type RunMode } from "@spector/core";
import { buildSystemLayers, type SystemLayer } from "../prompt";
import { BRAIN_PROFILES, profileForMode } from "../profiles";
import type { StructuredModel } from "../providers/types";
import { APP_HELP } from "./app-help";
import type { ConversationContext } from "./contracts";
import { ANSWER_PLAYBOOK, answerUserTurn, preferencesLayer, todayIn } from "./prompt";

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
): Promise<Answer> {
  const profile = BRAIN_PROFILES[profileForMode(mode)];
  const { data } = await model.generate({
    // Shown as it is written: the answer's JSON streams to `live` (its bottom line is read out of it as it arrives).
    ...(live ? { stream: true, onText: live.onText, onRestart: live.onRestart } : {}),
    binding: profile.composer,
    system: answerSystemLayers(ctx, mode),
    user: answerUserTurn(text, ctx, todayIn(ctx.timezone)),
    schema: Answer,
    maxTokens: profile.composerMaxTokens,
    context: { purpose: "compose" },
  });
  return normalizeAnswer(data);
}
