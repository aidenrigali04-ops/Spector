import { askConversation, CONVERSATION_PROMPT_VERSION, summarizeThread, type StructuredModel } from "@spector/brain";
import type { ConversationReading } from "@spector/core/messages";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { DocsReadCase, scoreDocsReadCase } from "./docs-read";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Ask Spector in a conversation, and a thread's summary (`packages/brain/src/features/messages/read.ts`), on an invented
 * channel: what an answer must say, whose it must say it is, which messages and records it points to, and when the only
 * right answer is that nobody said. The cases are built and checked against their messages in `scripts/features/messages-read.ts`.
 */
export const MESSAGES_READ_DATASET = "features/messages-read.jsonl";

const expects = DocsReadCase.shape.expect;
const Patterns = expects.shape.says;
export const MessagesReadCase = z.object({
  ...caseMeta,
  kind: z.enum(["ask", "summary"]),
  where: z.string(),
  /** Who asks. */
  reader: z.string(),
  messages: z.array(z.object({ id: z.string(), by: z.string(), at: z.string(), text: z.string(), files: z.array(z.string()).optional(), threadId: z.string().nullish() })),
  /** The messages are one thread, its first message first. */
  thread: z.boolean(),
  /** Null for a summary. */
  question: z.string().nullable(),
  earlier: z.array(z.object({ question: z.string(), answer: z.string() })).default([]),
  /** The firm's records given with a question, as for a document. */
  records: DocsReadCase.shape.records,
  /** As for a document, and in a summary what is said as settled, as still open, and what may not be called settled. */
  expect: expects.extend({ decided: Patterns, open: Patterns, neverDecided: Patterns }),
});
export type MessagesReadCase = z.infer<typeof MessagesReadCase>;

export function loadMessagesReadCases(): MessagesReadCase[] {
  const { cases, errors } = loadJsonl(MESSAGES_READ_DATASET, MessagesReadCase);
  if (errors.length) throw new Error(`${MESSAGES_READ_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export function runMessagesReadCase(c: MessagesReadCase, model: StructuredModel): Promise<ConversationReading> {
  const input = { where: c.where, reader: c.reader, messages: c.messages, hasOlder: false };
  return c.question === null ? summarizeThread(input, model) : askConversation({ ...input, question: c.question, earlier: c.earlier, records: c.records }, model, c.thread);
}

/** Scored as an answer about a document is, then a summary's parts. */
export function scoreMessagesReadCase(c: Pick<MessagesReadCase, "expect">, got: ConversationReading): FeatureScore {
  if (got.status === "empty") return { pass: false, why: "came back empty", got };
  const scored = scoreDocsReadCase(
    c,
    got.status === "answered"
      ? { status: "answered", dropped: got.dropped, points: got.points.map((p) => ({ text: p.text, unsure: p.unsure, records: p.records, from: p.from.map((m, index) => ({ index, label: null, text: m.text })) })) }
      : { status: got.status === "not_said" ? "not_in_document" : got.status },
  );
  const why = scored.why.replace("the document doesn't say", "nobody said").replace("the document answers it", "the messages answer it").replace("the passages it links to", "the messages it links to").replace("the right passages", "the right messages");
  if (!scored.pass || got.status !== "answered") return { ...scored, why, got };
  const inPart = (part: "decided" | "open") => got.points.filter((p) => p.part === part).map((p) => p.text.toLowerCase());
  const missing = (["decided", "open"] as const).flatMap((part) => c.expect[part].filter((w) => !inPart(part).some((said) => new RegExp(w).test(said))).map((w) => `${part}: ${w}`));
  if (missing.length) return { pass: false, why: `didn't say, as ${missing.join(" | ")}`, got };
  const wrong = inPart("decided").filter((said) => c.expect.neverDecided.some((w) => new RegExp(w).test(said)));
  if (wrong.length) return { pass: false, why: `called settled: ${wrong.join(" | ")}`, got };
  return { pass: true, why, got };
}

export const messagesRead: FeatureEval = {
  name: "messages-read",
  promptVersion: CONVERSATION_PROMPT_VERSION,
  cases: () => loadMessagesReadCases().map((c) => ({ id: c.id, group: c.kind, run: async (model) => scoreMessagesReadCase(c, await runMessagesReadCase(c, model)) })),
};
