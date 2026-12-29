import "server-only";
import { BrainError, NoRecordingError, publicErrorMessage, type CallContext, type StructuredModel } from "@spector/brain";
import { aiFeatureOn, aiRecorded, type AiFeature } from "@/lib/ai-features";
import { chatModel, turnRefusal, type TurnGateDeps } from "@/lib/chat-server";
import { firmDbFromEnv } from "@/lib/db";
import type { Member } from "@/lib/member";
import { flushWorkLog, workLogged } from "@/lib/work-log";

type Env = Record<string, string | undefined>;

export const AI_LIMIT_COPY = "You've reached today's limit for Spector. Try again tomorrow.";
export const AI_UNAVAILABLE_COPY = "Spector isn't available right now. Try again later.";
export const AI_SPEND_COPY = "Spector has reached its spending limit, so it can't answer right now. Ask your firm's owner.";
export const AI_NO_RECORDING_COPY = "This local copy answers from recordings, and there's none for that. Try one of the suggestions.";

export type AiRun<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

export interface AiRunInput<T> {
  feature: AiFeature;
  member: Pick<Member, "userId" | "firmId">;
  /** The matter what's read is filed on, for the work log. */
  matterId?: string | null;
  signal?: AbortSignal;
  /** What answers on a local copy (the feature's recordings). */
  recorded: () => StructuredModel;
  /** The feature's own call, on the model it's given. What it read was read as the member, before this. */
  call: (model: StructuredModel, context: Omit<CallContext, "purpose">) => Promise<T>;
}

/**
 * Runs one AI feature for a member, the same way for every product (docs/phases/ai-slices.md): its switch, the member's
 * daily limit and the firm's spend ledger (the chat's own gate, `turnRefusal`), the work log, and a failure in words a
 * person can use. Nothing is called, and nothing spent, for a refused run.
 */
export async function runAiFeature<T>(input: AiRunInput<T>, env: Env = process.env, gate: TurnGateDeps = {}): Promise<AiRun<T>> {
  if (!aiFeatureOn(env, input.feature)) return { ok: false, status: 404, message: AI_UNAVAILABLE_COPY };
  const refused = await turnRefusal(env, input.member, gate);
  if (refused) return { ok: false, status: refused.status, message: refused.status === 429 ? AI_LIMIT_COPY : AI_UNAVAILABLE_COPY };
  const model = aiRecorded(env) ? input.recorded() : chatModel(env);
  const db = await firmDbFromEnv(env);
  if (!model || !db) return { ok: false, status: 503, message: AI_UNAVAILABLE_COPY };
  const context = { firmId: input.member.firmId, memberId: input.member.userId, matterId: input.matterId ?? null };
  const logged = workLogged(model, db, context);
  try {
    return { ok: true, data: await input.call(logged, context) };
  } catch (err) {
    if (input.signal?.aborted) return { ok: false, status: 499, message: "Stopped." };
    if (err instanceof NoRecordingError) return { ok: false, status: 422, message: AI_NO_RECORDING_COPY };
    if (err instanceof BrainError && err.code === "spend_cap") return { ok: false, status: 503, message: AI_SPEND_COPY };
    // The code only: an error's own words can carry what was asked.
    console.error(`[spector] ${input.feature} failed:`, err instanceof BrainError ? err.code : (err as Error)?.name);
    return { ok: false, status: 502, message: publicErrorMessage(err) };
  } finally {
    await flushWorkLog(logged);
  }
}
