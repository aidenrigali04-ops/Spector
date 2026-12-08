import type { SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isRlsRefusal, pgCode, type Actor } from "./errors";

/**
 * Conversations per member and, optionally, per matter. Every read and write runs as the member, so
 * `private.can_read_conversation` decides: only the member who started a conversation reads it, and only
 * while they can read its matter. Conversations are kept until the member deletes them.
 */

/** A stored answer. The same fields as `Answer` in `@spector/core`; parse it with core's schema to use it. */
export interface StoredAnswer {
  bottomLine: string;
  why: { point: string; source?: unknown }[];
  missing: { flag: string; severity?: string; source?: unknown }[];
  nextStep: string;
  notInRecord: boolean;
}

/** A stored general answer: `GeneralAnswer` in `@spector/core` (free text from general knowledge, labelled). */
export interface StoredGeneralAnswer {
  kind: "general";
  text: string;
  general: boolean;
  citations: string[];
  quotes: { text: string; found: boolean }[];
}

export interface UserMessageContent {
  text: string;
  slash: "cite-check" | "remember" | null;
  mode: "quick" | "thorough";
  /** The attached or checked document: its name and SHA-256 only, never its text (Choice 5). */
  document: { name: string; sha256: string } | null;
}

export type AssistantMessageContent =
  | { kind: "answer"; answer: StoredAnswer | StoredGeneralAnswer; sources: unknown[]; final: boolean }
  /** A question asked back; `slash: "remember"` marks the reply to a `/remember`, which is not a turn. */
  | { kind: "clarify"; question: string; slash?: "remember" }
  | { kind: "error"; message: string };

export type MessageContent = UserMessageContent | AssistantMessageContent;

export type MessageRow =
  | { id: string; role: "user"; content: UserMessageContent; createdAt: string }
  | { id: string; role: "assistant"; content: AssistantMessageContent; createdAt: string };

export interface ConversationRow {
  id: string;
  title: string | null;
  matterId: string | null;
  matterName: string | null;
  /** What Spector keeps of the earlier messages (C6), or null when nothing is summarized. */
  summary: string | null;
  /** ISO time: messages at or before it are covered by `summary`. */
  summaryThrough: string | null;
  /** Oldest first. */
  messages: MessageRow[];
}

export interface ConversationListRow {
  id: string;
  title: string | null;
  matterId: string | null;
  matterName: string | null;
  updatedAt: string;
}

/** A message was written to a conversation the member can't read (or that doesn't exist). */
export class ConversationNotFound extends Error {
  constructor() {
    super("conversation not found");
    this.name = "ConversationNotFound";
  }
}

export const TITLE_MAX = 80;
const LIST_DEFAULT = 50;
const LIST_MAX = 200;

/** The title: the first question, spaces collapsed, cut at 80 characters (whole code points). */
export function conversationTitle(question: string): string | null {
  const text = question.replace(/\s+/g, " ").trim();
  if (text === "") return null;
  return Array.from(text).slice(0, TITLE_MAX).join("").trimEnd();
}

/** Starts a conversation for the member, unfiled or on a matter they can read. */
export async function createConversation(
  db: SpectorDb,
  m: Actor,
  input: { matterId: string | null },
): Promise<{ id: string } | { error: "not_allowed" }> {
  if (input.matterId !== null && !isUuid(input.matterId)) return { error: "not_allowed" };
  const id = crypto.randomUUID();
  try {
    await db.asMember(m.userId, (q) =>
      q.query("insert into public.conversations (id, workspace_id, matter_id, created_by) values ($1, $2, $3, $4)", [
        id,
        m.firmId,
        input.matterId,
        m.userId,
      ]),
    );
  } catch (err) {
    // Refused by the read rule, or a matter that doesn't exist or is in another firm.
    if (isRlsRefusal(err) || pgCode(err) === "23503") return { error: "not_allowed" };
    throw err;
  }
  return { id };
}

const LIST_SELECT = `
  select c.id::text as id, c.title, c.matter_id::text as "matterId", mt.name as "matterName",
         to_char(c.updated_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "updatedAt"
  from public.conversations c
  left join public.matters mt on mt.id = c.matter_id`;

/** One conversation with its messages, or null when it doesn't exist or the member can't read it. */
export async function getConversation(db: SpectorDb, m: Actor, id: string): Promise<ConversationRow | null> {
  if (!isUuid(id)) return null;
  return db.asMember(m.userId, async (q) => {
    const c = (
      await q.query<Omit<ConversationRow, "messages">>(
        `select c.id::text as id, c.title, c.matter_id::text as "matterId", mt.name as "matterName", c.summary,
                to_char(c.summary_through at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "summaryThrough"
         from public.conversations c
         left join public.matters mt on mt.id = c.matter_id
         where c.id = $1 and c.workspace_id = $2`,
        [id, m.firmId],
      )
    ).rows[0];
    if (!c) return null;
    const messages = await q.query<MessageRow>(
      `select id::text as id, role::text as role, content,
              to_char(created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "createdAt"
       from public.messages where conversation_id = $1 order by created_at, id`,
      [id],
    );
    return { ...c, messages: messages.rows };
  });
}

/** The member's conversations, most recently active first; optionally one matter's. */
export async function listConversations(
  db: SpectorDb,
  m: Actor,
  opts: { matterId?: string; limit?: number } = {},
): Promise<ConversationListRow[]> {
  if (opts.matterId !== undefined && !isUuid(opts.matterId)) return [];
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? LIST_DEFAULT), 1), LIST_MAX);
  const r = await db.asMember(m.userId, (q) =>
    q.query<ConversationListRow>(
      `${LIST_SELECT}
       where c.workspace_id = $1 and c.created_by = $2 and ($3::uuid is null or c.matter_id = $3::uuid)
       order by c.updated_at desc, c.id
       limit $4`,
      [m.firmId, m.userId, opts.matterId ?? null, limit],
    ),
  );
  return r.rows;
}

/**
 * Adds a message, written as the member (an assistant message too, with role 'assistant'). The first
 * question becomes the title. Throws `ConversationNotFound` when the member can't write to it.
 */
export async function addMessage(db: SpectorDb, m: Actor, conversationId: string, role: "user", content: UserMessageContent): Promise<{ id: string }>;
export async function addMessage(
  db: SpectorDb,
  m: Actor,
  conversationId: string,
  role: "assistant",
  content: AssistantMessageContent,
): Promise<{ id: string }>;
export async function addMessage(
  db: SpectorDb,
  m: Actor,
  conversationId: string,
  role: "user" | "assistant",
  content: MessageContent,
): Promise<{ id: string }> {
  if (!isUuid(conversationId)) throw new ConversationNotFound();
  const id = crypto.randomUUID();
  const title = role === "user" ? conversationTitle((content as UserMessageContent).text) : null;
  try {
    await db.asMember(m.userId, async (q) => {
      // Touching the conversation moves it to the top of the list; the title is set once.
      const touched = await q.query(
        "update public.conversations set title = coalesce(title, $2) where id = $1 and workspace_id = $3 returning id",
        [conversationId, title, m.firmId],
      );
      if (touched.rows.length === 0) throw new ConversationNotFound();
      await q.query("insert into public.messages (id, conversation_id, workspace_id, role, content, created_by) values ($1, $2, $3, $4, $5, $6)", [
        id,
        conversationId,
        m.firmId,
        role,
        JSON.stringify(content),
        m.userId,
      ]);
    });
  } catch (err) {
    if (err instanceof ConversationNotFound || isRlsRefusal(err)) throw new ConversationNotFound();
    throw err;
  }
  return { id };
}

/** Stores an answer's source results and marks it final. Does nothing to a message the member can't read. */
export async function settleAnswer(db: SpectorDb, m: Actor, messageId: string, sources: readonly unknown[]): Promise<void> {
  if (!isUuid(messageId)) return;
  await db.asMember(m.userId, (q) =>
    q.query(
      `update public.messages
       set content = content || jsonb_build_object('sources', $2::jsonb, 'final', true)
       where id = $1 and role = 'assistant' and content->>'kind' = 'answer'`,
      [messageId, JSON.stringify(sources)],
    ),
  );
}

/** Deletes one of the member's conversations and its messages. Nothing is deleted automatically. */
export async function deleteConversation(db: SpectorDb, m: Actor, id: string): Promise<"ok" | "not_found"> {
  if (!isUuid(id)) return "not_found";
  const r = await db.asMember(m.userId, (q) =>
    q.query("delete from public.conversations where id = $1 and workspace_id = $2 returning id", [id, m.firmId]),
  );
  return r.rows.length > 0 ? "ok" : "not_found";
}
