import type { Actor } from "./errors";
import type { Queryable, SpectorDb } from "../types";
import { isUuid } from "./clients";
import type { AssistantMessageContent, MessageContent, UserMessageContent } from "./conversations";

/**
 * What a conversation turn may draw on: the same shape as `ConversationContext` in `@spector/brain`
 * (`converse()` takes this object as `ctx`). Built in SQL as the signed-in member, so the model is given
 * only what `can_read_conversation`, `can_read_matter` and the run policies let that member read.
 */
export interface ConversationContext {
  documents: { name: string; text: string }[];
  /** The conversation's matter, or null for an unfiled chat. */
  matterId: string | null;
  facts: { id: string; label: string; value: string }[];
  checks: { runRef: string; documentName: string; line: string }[];
  jurisdiction: string | null;
  preferences: { answerLength: "short" | "standard"; citationStyle: "bluebook" | "plain" };
  memories: string[];
  history: { summary: string | null; turns: { role: "user" | "assistant"; text: string }[] };
}

/** The history turns sent with a question (the plan's Choice 6; brain's `HISTORY_TURNS`). */
export const CONTEXT_HISTORY_TURNS = 6;
/** Filed checks given to the model, newest filed first. */
export const CONTEXT_CHECKS_MAX = 20;

/**
 * The context for the next turn of a conversation, or null when the member can't read it (the same answer
 * as an unknown id). `documents` are the turn's documents as the browser sent them; they are passed through.
 * Call it before `addMessage` stores the new question, so the question isn't in its own history.
 */
export async function buildChatContext(
  db: SpectorDb,
  m: Actor,
  conversationId: string,
  documents: { name: string; text: string }[],
): Promise<ConversationContext | null> {
  if (!isUuid(conversationId)) return null;
  return db.asMember(m.userId, async (q) => {
    const conv = (
      await q.query<{ matterId: string | null; summary: string | null }>(
        `select matter_id::text as "matterId", summary from public.conversations where id = $1 and workspace_id = $2`,
        [conversationId, m.firmId],
      )
    ).rows[0];
    if (!conv) return null;
    const facts = await matterFacts(q, conv.matterId);
    return {
      documents: documents.map((d) => ({ name: d.name, text: d.text })),
      matterId: conv.matterId,
      facts: facts.map(({ id, label, value }) => ({ id, label, value })),
      checks: await filedChecks(q, conv.matterId),
      jurisdiction: jurisdictionOf(facts),
      preferences: await preferencesNotBuiltYet(q),
      memories: await memoriesNotBuiltYet(q),
      history: { summary: conv.summary, turns: await lastTurns(q, conversationId) },
    };
  });
}

/** Checks filed to the conversation's matter that the member can read (RLS on verification_runs), with their counts line. */
async function filedChecks(q: Queryable, matterId: string | null): Promise<ConversationContext["checks"]> {
  if (matterId === null) return [];
  const r = await q.query<{ runRef: string; documentName: string; line: string }>(
    `select run_ref as "runRef", coalesce(document_name, '') as "documentName", summary->>'line' as line
     from public.verification_runs
     where matter_id = $1 and task = 'cite_check' and run_ref is not null and summary->>'line' is not null
     order by filed_at desc nulls last, started_at desc
     limit $2`,
    [matterId, CONTEXT_CHECKS_MAX],
  );
  return r.rows;
}

/** The matter's fact sheet the member can read (RLS on matter_facts), oldest first. */
async function matterFacts(q: Queryable, matterId: string | null): Promise<{ id: string; kind: string; label: string; value: string }[]> {
  if (matterId === null) return [];
  const r = await q.query<{ id: string; kind: string; label: string; value: string }>(
    `select id::text as id, kind, label, value from public.matter_facts where matter_id = $1 order by created_at, id`,
    [matterId],
  );
  return r.rows;
}

/**
 * The matter's jurisdiction: its most recently added jurisdiction fact. Null without one
 * (C6 adds the member's default).
 */
function jurisdictionOf(facts: { kind: string; value: string }[]): string | null {
  return facts.filter((f) => f.kind === "jurisdiction").at(-1)?.value ?? null;
}

/** The member's answer preferences. The defaults until Task C6 stores them. */
async function preferencesNotBuiltYet(_q: Queryable): Promise<ConversationContext["preferences"]> {
  return { answerLength: "standard", citationStyle: "bluebook" };
}

/** What the member asked Spector to remember. Empty until Task C6 stores it. */
async function memoriesNotBuiltYet(_q: Queryable): Promise<string[]> {
  return [];
}

/** The last six turns, oldest first, as text. Error replies are not turns. */
async function lastTurns(q: Queryable, conversationId: string): Promise<ConversationContext["history"]["turns"]> {
  const r = await q.query<{ role: "user" | "assistant"; content: MessageContent }>(
    `select role::text as role, content from public.messages
     where conversation_id = $1 and role in ('user', 'assistant')
       and not (role = 'assistant' and content->>'kind' = 'error')
     order by created_at desc, id desc
     limit $2`,
    [conversationId, CONTEXT_HISTORY_TURNS],
  );
  return r.rows
    .reverse()
    .map((row) => ({ role: row.role, text: row.role === "user" ? (row.content as UserMessageContent).text : assistantText(row.content as AssistantMessageContent) }))
    .filter((t) => t.text !== "");
}

/** An assistant reply as plain text: the bottom line, the reasons, the next step; or the question asked back. */
export function assistantText(c: AssistantMessageContent): string {
  switch (c.kind) {
    case "answer":
      return [c.answer.bottomLine, ...c.answer.why.map((w) => `- ${w.point}`), c.answer.nextStep]
        .map((s) => (typeof s === "string" ? s.trim() : ""))
        .filter((s) => s !== "")
        .join("\n");
    case "clarify":
      return c.question;
    case "error":
      return "";
  }
}
