import type { SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isRlsRefusal, pgCode, type Actor } from "./errors";

/**
 * Feedback on answers (chat phase 1): a thumbs up or down on an assistant message, with an optional reason
 * and an optional sentence index. Written and read as the member, with row-level security: a member gives
 * feedback only on an answer in a chat they can read, and reads only their own, while they can still read
 * the chat (the wall follows its current matter). Stored per firm; never used as eval data before go-live
 * and the firm's opt-in.
 */

export type FeedbackRating = "up" | "down";

/** The database's limits. */
export const FEEDBACK_REASON_MAX = 1000;
export const FEEDBACK_SENTENCE_MAX = 999;

export interface FeedbackInput {
  messageId: string;
  /** When given, the message must be in this chat (else `not_found`). */
  conversationId?: string;
  rating: FeedbackRating;
  /** Why, in the member's words. Blank is none. */
  reason?: string | null;
  /** The sentence the feedback is about (0 is the first), or none for the whole answer. */
  sentenceIndex?: number | null;
}

export interface FeedbackRow {
  id: string;
  messageId: string;
  conversationId: string;
  rating: FeedbackRating;
  reason: string | null;
  sentenceIndex: number | null;
  /** ISO time. */
  createdAt: string;
}

/**
 * Records one piece of feedback. `invalid`: the input breaks a limit. `not_found`: the message is unknown, not
 * an answer, or in a chat the member can't read (the same answer for each, so nothing is revealed).
 */
export async function addAnswerFeedback(db: SpectorDb, m: Actor, input: FeedbackInput): Promise<{ id: string } | "not_found" | "invalid"> {
  const reason = input.reason?.trim() || null;
  const sentence = input.sentenceIndex ?? null;
  if (input.rating !== "up" && input.rating !== "down") return "invalid";
  if (reason !== null && reason.length > FEEDBACK_REASON_MAX) return "invalid";
  if (sentence !== null && (!Number.isInteger(sentence) || sentence < 0 || sentence > FEEDBACK_SENTENCE_MAX)) return "invalid";
  if (!isUuid(input.messageId) || (input.conversationId !== undefined && !isUuid(input.conversationId))) return "not_found";
  try {
    const r = await db.asMember(m.userId, (q) =>
      q.query<{ id: string }>(
        `insert into public.answer_feedback (workspace_id, member_id, conversation_id, message_id, rating, reason, sentence_index)
         select $1, $2, m.conversation_id, m.id, $4, $5, $6 from public.messages m
         where m.id = $3 and ($7::uuid is null or m.conversation_id = $7::uuid)
         returning id::text as id`,
        [m.firmId, m.userId, input.messageId, input.rating, reason, sentence, input.conversationId ?? null],
      ),
    );
    const row = r.rows[0];
    return row ? { id: row.id } : "not_found";
  } catch (err) {
    if (isRlsRefusal(err) || pgCode(err) === "23503") return "not_found";
    throw err;
  }
}

/** The member's own feedback on one answer, newest first; none when they can't read its chat. */
export async function listAnswerFeedback(db: SpectorDb, m: Actor, messageId: string): Promise<FeedbackRow[]> {
  if (!isUuid(messageId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<FeedbackRow>(
      `select id::text as id, message_id::text as "messageId", conversation_id::text as "conversationId", rating, reason,
              sentence_index as "sentenceIndex", created_at as "createdAt"
       from public.answer_feedback where message_id = $1 and workspace_id = $2
       order by created_at desc, id`,
      [messageId, m.firmId],
    ),
  );
  return r.rows.map((x) => ({ ...x, createdAt: new Date(x.createdAt).toISOString() }));
}
