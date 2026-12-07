import "server-only";
import { addAnswerFeedback, FEEDBACK_REASON_MAX, FEEDBACK_SENTENCE_MAX, isUuid, type Actor, type SpectorDb } from "@spector/db";
import { z } from "zod";

/**
 * Recording feedback on an answer (chat phase 1): a thumbs up or down, an optional reason and an optional
 * sentence index, stored per firm behind the walls (`addAnswerFeedback`). Not eval data until go-live and the
 * firm's opt-in. Kept apart from the route file so it can be tested without a server.
 */

export const FEEDBACK_SAVED_COPY = "Thanks. Your feedback was saved.";
export const FEEDBACK_NOT_FOUND_COPY = "This answer wasn't found.";
export const FEEDBACK_INVALID_COPY = "The feedback couldn't be read.";

export const FeedbackBody = z.object({
  messageId: z.string(),
  rating: z.enum(["up", "down"]),
  reason: z.string().max(FEEDBACK_REASON_MAX).nullable().optional(),
  sentenceIndex: z.number().int().min(0).max(FEEDBACK_SENTENCE_MAX).nullable().optional(),
});

/** The response to `POST /api/chats/<id>/feedback`, for a signed-in member with the firm database open. */
export async function recordFeedback(db: SpectorDb, member: Actor, conversationId: string, request: Request): Promise<Response> {
  if (!isUuid(conversationId)) return Response.json({ error: FEEDBACK_NOT_FOUND_COPY }, { status: 404 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: FEEDBACK_INVALID_COPY }, { status: 400 });
  }
  const parsed = FeedbackBody.safeParse(body);
  if (!parsed.success) return Response.json({ error: FEEDBACK_INVALID_COPY }, { status: 400 });
  const { messageId, rating, reason, sentenceIndex } = parsed.data;
  const saved = await addAnswerFeedback(db, member, { messageId, conversationId, rating, reason: reason ?? null, sentenceIndex: sentenceIndex ?? null });
  if (saved === "invalid") return Response.json({ error: FEEDBACK_INVALID_COPY }, { status: 400 });
  // An unknown answer and one in a chat the member can't read get the same words and status.
  if (saved === "not_found") return Response.json({ error: FEEDBACK_NOT_FOUND_COPY }, { status: 404 });
  return Response.json({ id: saved.id, message: FEEDBACK_SAVED_COPY }, { status: 201 });
}
