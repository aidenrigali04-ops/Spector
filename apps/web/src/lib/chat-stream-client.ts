import { Badge, ChangeProposal, ChatAnswer, CheckResult, FactProposal, Intent, RecallSource, Suggestions, type ChatEvent } from "@spector/core";
import { z } from "zod";

/**
 * Reads a conversation turn's NDJSON stream (`POST /api/chats/<id>/messages`) in the browser. Every line is
 * checked against the event schema; anything else ends the turn with STREAM_ERROR_COPY, so the reader
 * never shows a half-understood answer. Browser-safe.
 */

export const STREAM_ERROR_COPY = "Spector hit a problem generating this answer. Please try again.";

const CheckViewSchema = z.object({
  outcome: z.string(),
  reason: z.string(),
  evidenceText: z.string().optional(),
  quotedText: z.string().optional(),
});

/** A checked citation as the browser may read it (core's `CitationView`). */
const CitationSchema = z.object({
  id: z.string(),
  rawText: z.string(),
  proposition: z.string().optional(),
  quotedText: z.string().optional(),
  authorityKind: z.enum(["case", "statute", "record", "other"]).optional(),
  sourceLabel: z.string().optional(),
  page: z.number().optional(),
  checks: z.record(z.string(), CheckViewSchema),
  badge: Badge.optional(),
});

const QuoteSchema = z.enum(["exact", "exact_with_alterations", "mismatch", "not_found"]);
const FieldSchema = z.enum(["bottomLine", "why", "missing", "nextStep", "text"]);

/** What an answer from the matter's records rested on (core's `RecordScope`). */
export const RecordScopeSchema = z.object({
  quoted: z.number().int().min(0),
  pages: z.number().int().min(0),
  review: z.object({ id: z.string(), covers: z.boolean(), finishedAt: z.string().nullable() }).nullable(),
});

export const ChatEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("routed"), intent: Intent, writtenFrom: z.array(z.string()).optional() }),
  z.object({ type: z.literal("recalled"), source: RecallSource }),
  z.object({ type: z.literal("clarify"), question: z.string() }),
  z.object({ type: z.literal("start_check") }),
  z.object({ type: z.literal("text_delta"), text: z.string(), reset: z.boolean().optional() }),
  z.object({ type: z.literal("answer_draft"), text: z.string(), reset: z.boolean().optional() }),
  z.object({ type: z.literal("answer"), messageId: z.string(), answer: ChatAnswer }),
  z.object({ type: z.literal("record_scope"), scope: RecordScopeSchema }),
  z.object({
    type: z.literal("source"),
    item: z.enum(["why", "missing"]),
    index: z.number().int().min(0),
    citation: CitationSchema.nullable(),
    quote: QuoteSchema.nullable(),
    support: CheckResult.nullable().optional(),
  }),
  z.object({ type: z.literal("mention"), field: FieldSchema, index: z.number().int().min(0).nullable(), text: z.string(), citation: CitationSchema }),
  z.object({ type: z.literal("text_unchecked") }),
  z.object({ type: z.literal("final"), messageId: z.string() }),
  z.object({ type: z.literal("suggestions"), suggestions: Suggestions }),
  z.object({ type: z.literal("facts"), proposals: z.array(FactProposal).max(3) }),
  z.object({ type: z.literal("changes"), proposals: z.array(ChangeProposal).max(3) }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);

/** One stream line as an event, or null when it isn't one. */
export function parseChatLine(line: string): ChatEvent | null {
  try {
    const parsed = ChatEventSchema.safeParse(JSON.parse(line));
    return parsed.success ? (parsed.data as ChatEvent) : null;
  } catch {
    return null;
  }
}

/** The events that end a turn. `final` ends the answer; `suggestions` and `facts` (in a matter chat) may still follow it. */
const ENDS = new Set<ChatEvent["type"]>(["error", "start_check"]);
/** What may come after `final`, in either order. Anything else ends the read, unread. */
const AFTER_FINAL = new Set<ChatEvent["type"]>(["suggestions", "facts", "changes"]);

/**
 * Calls `on` with each event of a turn's stream, in order. A refused request (an error status) gives one
 * `error` with the server's message. A bad line, or a stream that stops before the turn ends, gives
 * `error` with STREAM_ERROR_COPY, and nothing after it is read. A stream that closes after `final` ends quietly
 * (`suggestions` and, in a matter chat, `facts` may follow `final`). When `signal` is aborted (the reader left)
 * it returns quietly: no error.
 */
export async function readChatStream(res: Response, on: (e: ChatEvent) => void, signal?: AbortSignal): Promise<void> {
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
    on({ type: "error", message: typeof body?.error === "string" ? body.error : STREAM_ERROR_COPY });
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let answered = false;
  const handle = (line: string): boolean => {
    if (!line.trim()) return false;
    const event = parseChatLine(line);
    if (!event) {
      on({ type: "error", message: STREAM_ERROR_COPY });
      return true;
    }
    if (answered && !AFTER_FINAL.has(event.type)) return true;
    on(event);
    if (event.type === "final") answered = true;
    return ENDS.has(event.type);
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (handle(line)) return;
      }
    }
    buffer += decoder.decode();
    if (buffer.trim() && handle(buffer)) return;
    if (signal?.aborted || answered) return;
    on({ type: "error", message: STREAM_ERROR_COPY });
  } catch {
    if (signal?.aborted || answered) return;
    on({ type: "error", message: STREAM_ERROR_COPY });
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
