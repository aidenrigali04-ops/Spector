import type { RecallSource, RecordScope } from "@spector/core";
import type { SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isRlsRefusal, isViewOnly, pgCode, type Actor } from "./errors";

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

/** A stored general answer: `GeneralAnswer` in `@spector/core` (free text, labelled with what it was made of). */
export interface StoredGeneralAnswer {
  kind: "general";
  text: string;
  general: boolean;
  citations: string[];
  quotes: { text: string; found: boolean }[];
  /** On a text the member asked for: the names of the documents it was written from, empty when there were none. */
  writtenFrom?: string[];
}

export interface UserMessageContent {
  text: string;
  slash: "cite-check" | "remember" | null;
  mode: "quick" | "thorough";
  /** The attached or checked document: its name and SHA-256 only, never its text (Choice 5). */
  document: { name: string; sha256: string } | null;
  /**
   * The names in the text (the chat box's chips) by place, and the firm's documents read with it by id, never their
   * text. Absent when none; read back through the web app's own shapes (`sentWith`).
   */
  chips?: unknown[];
  reads?: unknown[];
  /** It asked for a text to be written. Absent otherwise. */
  writes?: true;
}

export type AssistantMessageContent =
  /** `suggestions`: the next prompts offered under it (`saveSuggestions`), absent when none were. */
  /** `recalled`: the earlier work it used (chat recall), so a reload shows "Using:"; absent when none. */
  | {
      kind: "answer";
      answer: StoredAnswer | StoredGeneralAnswer;
      sources: unknown[];
      final: boolean;
      suggestions?: string[];
      recalled?: RecallSource;
      /** Which of the matter's record pages it could quote (phase D, slice 5); absent outside a matter with records. */
      recordScope?: RecordScope;
      /** A card under it offered a change to confirm (`markChangeOffered`). The card itself is never stored. */
      changeOffered?: true;
    }
  /** A question asked back; `slash: "remember"` marks the reply to a `/remember`, which is not a turn. */
  | { kind: "clarify"; question: string; slash?: "remember"; changeOffered?: true }
  | { kind: "error"; message: string };

export type MessageContent = UserMessageContent | AssistantMessageContent;

export type MessageRow =
  | { id: string; role: "user"; content: UserMessageContent; createdAt: string }
  | { id: string; role: "assistant"; content: AssistantMessageContent; createdAt: string };

export interface ConversationRow {
  id: string;
  title: string | null;
  /** The member started it. False: it was shared with them, and they read it only. */
  owned: boolean;
  /** Who started it, for a chat shared with the member; null for their own. */
  sharedBy: string | null;
  /** The member's own marks (conversation_marks). */
  pinned: boolean;
  archived: boolean;
  matterId: string | null;
  matterName: string | null;
  /** A client chat's client (a chat on a client with no matter chosen); null for an unfiled or matter chat. */
  clientId: string | null;
  clientName: string | null;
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
  clientId: string | null;
  clientName: string | null;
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

/**
 * What a chat is about: nothing yet, a client with no matter chosen, or a matter. A matter's `clientId` is the client
 * the person picked it under: checked against the matter's own client, so a mismatched pair is refused. Null only for
 * an old request that named the matter alone.
 */
export type ConversationScope =
  | { kind: "unfiled" }
  | { kind: "client"; clientId: string }
  | { kind: "matter"; matterId: string; clientId: string | null }
  /** Beside an agreement: filed where it is, and read only by those who can read it. */
  | { kind: "agreement"; agreementId: string };

/** The scope of an old `{ matterId }` input. */
const scopeOf = (input: ConversationScope | { matterId: string | null }): ConversationScope =>
  "kind" in input ? input : input.matterId === null ? { kind: "unfiled" } : { kind: "matter", matterId: input.matterId, clientId: null };

/**
 * Starts a conversation for the member: unfiled, on a client they can read, on a matter they can read (whose client
 * is the one given), or beside an agreement they can read, filed where it is. Anything else is "not_allowed", the same
 * for an unknown id as for one they can't read.
 */
export async function createConversation(
  db: SpectorDb,
  m: Actor,
  input: ConversationScope | { matterId: string | null },
): Promise<{ id: string } | { error: "not_allowed" }> {
  const scope = scopeOf(input);
  let matterId = scope.kind === "matter" ? scope.matterId : null;
  let clientId = scope.kind === "client" ? scope.clientId : null;
  const pairClient = scope.kind === "matter" ? scope.clientId : null;
  const agreementId = scope.kind === "agreement" ? scope.agreementId : null;
  if ([matterId, clientId, pairClient, agreementId].some((v) => v !== null && !isUuid(v))) return { error: "not_allowed" };
  const id = crypto.randomUUID();
  try {
    const made = await db.asMember(m.userId, async (q) => {
      if (pairClient !== null) {
        // The matter's own client, as the member reads it: none (unreadable or unknown) or another client is refused.
        const own = await q.query<{ clientId: string }>(
          "select client_id::text as \"clientId\" from public.matters where id = $1 and workspace_id = $2",
          [matterId, m.firmId],
        );
        if (own.rows[0]?.clientId !== pairClient) return false;
      }
      if (agreementId !== null) {
        const filed = await q.query<{ matterId: string | null; clientId: string | null }>(
          `select matter_id::text as "matterId", client_id::text as "clientId" from public.agreements
           where id = $1 and workspace_id = $2 and deleted_at is null`,
          [agreementId, m.firmId],
        );
        const at = filed.rows[0];
        if (!at) return false;
        matterId = at.matterId;
        clientId = at.matterId === null ? at.clientId : null;
        await q.query(
          "insert into public.conversations (id, workspace_id, matter_id, client_id, created_by, agreement_id) values ($1, $2, $3, $4, $5, $6)",
          [id, m.firmId, matterId, clientId, m.userId, agreementId],
        );
        return true;
      }
      await q.query(
        "insert into public.conversations (id, workspace_id, matter_id, client_id, created_by) values ($1, $2, $3, $4, $5)",
        [id, m.firmId, matterId, clientId, m.userId],
      );
      return true;
    });
    if (!made) return { error: "not_allowed" };
  } catch (err) {
    // Refused by the read rule, or a matter or client that doesn't exist or is in another firm.
    if (isRlsRefusal(err) || pgCode(err) === "23503") return { error: "not_allowed" };
    throw err;
  }
  return { id };
}

const LIST_SELECT = `
  select c.id::text as id, c.title, c.matter_id::text as "matterId", mt.name as "matterName",
         c.client_id::text as "clientId", cl.name as "clientName",
         to_char(c.updated_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "updatedAt"
  from public.conversations c
  left join public.matters mt on mt.id = c.matter_id
  left join public.clients cl on cl.id = c.client_id`;

/** Whether the member owns the row `c`, who shared it otherwise, and the member's marks (`mk`); `$3` is the member. */
const OWNED_AND_MARKS = `(c.created_by = $3) as owned,
  case when c.created_by = $3 then null
       else coalesce((select coalesce(nullif(p.display_name, ''), p.email) from public.profiles p where p.id = c.created_by), 'A colleague')
  end as "sharedBy",
  (mk.pinned_at is not null) as pinned, (mk.archived_at is not null) as archived`;

/** One conversation with its messages, or null when it doesn't exist or the member can't read it. */
export async function getConversation(db: SpectorDb, m: Actor, id: string): Promise<ConversationRow | null> {
  if (!isUuid(id)) return null;
  return db.asMember(m.userId, async (q) => {
    const c = (
      await q.query<Omit<ConversationRow, "messages">>(
        `select c.id::text as id, c.title, c.matter_id::text as "matterId", mt.name as "matterName",
                c.client_id::text as "clientId", cl.name as "clientName", c.summary,
                to_char(c.summary_through at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "summaryThrough",
                ${OWNED_AND_MARKS}
         from public.conversations c
         left join public.matters mt on mt.id = c.matter_id
         left join public.clients cl on cl.id = c.client_id
         left join public.conversation_marks mk on mk.conversation_id = c.id and mk.user_id = $3
         where c.id = $1 and c.workspace_id = $2`,
        [id, m.firmId, m.userId],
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

/**
 * The chat beside an agreement the member asked in last, with its messages: what its panel opens with. One they
 * archived was put away, so it isn't brought back. Null when there's none, or they can't read the agreement.
 */
export async function latestAgreementChat(db: SpectorDb, m: Actor, agreementId: string): Promise<ConversationRow | null> {
  if (!isUuid(agreementId)) return null;
  const latest = await db.asMember(m.userId, (q) =>
    q.query<{ id: string }>(
      `select c.id::text as id from public.conversations c
       where c.agreement_id = $1 and c.workspace_id = $2 and c.created_by = $3
         and not exists (select 1 from public.conversation_marks mk
                         where mk.conversation_id = c.id and mk.user_id = $3 and mk.archived_at is not null)
       order by (select max(ms.created_at) from public.messages ms where ms.conversation_id = c.id) desc nulls last, c.updated_at desc, c.id limit 1`,
      [agreementId, m.firmId, m.userId],
    ),
  );
  const id = latest.rows[0]?.id;
  return id ? getConversation(db, m, id) : null;
}

/** The agreement a chat was started beside, for its page's link back; null when there's none or the member can't read the chat. */
export async function chatAgreement(db: SpectorDb, m: Actor, id: string): Promise<{ id: string; title: string } | null> {
  if (!isUuid(id)) return null;
  const r = await db.asMember(m.userId, (q) =>
    q.query<{ id: string; title: string }>(
      `select a.id::text as id, a.title from public.conversations c join public.agreements a on a.id = c.agreement_id
       where c.id = $1 and c.workspace_id = $2`,
      [id, m.firmId],
    ),
  );
  return r.rows[0] ?? null;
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

/**
 * Stores the next prompts offered under an answer (core's `cleanSuggestions` holds them first), so a reload shows
 * them. Does nothing to a message the member can't read, or to one that isn't an answer.
 */
export async function saveSuggestions(db: SpectorDb, m: Actor, messageId: string, suggestions: readonly string[]): Promise<void> {
  if (!isUuid(messageId)) return;
  await db.asMember(m.userId, (q) =>
    q.query(
      `update public.messages
       set content = content || jsonb_build_object('suggestions', $2::jsonb)
       where id = $1 and role = 'assistant' and content->>'kind' = 'answer'`,
      [messageId, JSON.stringify(suggestions)],
    ),
  );
}

/**
 * Marks the member's own reply as one a change card was shown under. The card is never stored, so a reopened chat
 * can only say one was there.
 */
export async function markChangeOffered(db: SpectorDb, m: Actor, messageId: string): Promise<void> {
  if (!isUuid(messageId)) return;
  await db.asMember(m.userId, (q) =>
    q.query(
      `update public.messages
       set content = content || '{"changeOffered": true}'::jsonb
       where id = $1 and role = 'assistant' and content->>'kind' in ('answer', 'clarify')`,
      [messageId],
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

/** A chat in the member's list: their own and those shared with them, with their marks. */
export interface ChatListRow {
  id: string;
  title: string | null;
  updatedAt: string;
  owned: boolean;
  sharedBy: string | null;
  pinned: boolean;
  archived: boolean;
  matterId: string | null;
  matterName: string | null;
  clientId: string | null;
  clientName: string | null;
}

/**
 * The chats in the member's list, pinned first and then the most recently active: their own and those shared with
 * them (the read rule decides, so a walled matter's chat never appears). `archived`: the archived ones instead.
 */
export async function listChats(
  db: SpectorDb,
  m: Actor,
  opts: { archived?: boolean; limit?: number } = {},
): Promise<ChatListRow[]> {
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? LIST_DEFAULT), 1), LIST_MAX);
  const r = await db.asMember(m.userId, (q) =>
    q.query<ChatListRow>(
      `select c.id::text as id, c.title, c.matter_id::text as "matterId", mt.name as "matterName",
              c.client_id::text as "clientId", cl.name as "clientName",
              to_char(c.updated_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "updatedAt",
              ${OWNED_AND_MARKS}
       from public.conversations c
       left join public.matters mt on mt.id = c.matter_id
       left join public.clients cl on cl.id = c.client_id
       left join public.conversation_marks mk on mk.conversation_id = c.id and mk.user_id = $3
       where c.workspace_id = $1 and (mk.archived_at is not null) = $2
       order by (mk.pinned_at is not null) desc, mk.pinned_at desc nulls last, c.updated_at desc, c.id
       limit $4`,
      [m.firmId, opts.archived === true, m.userId, limit],
    ),
  );
  return r.rows;
}

/** Renames one of the member's own chats. A blank title is refused; a long one is cut as a first question is. */
export async function renameConversation(db: SpectorDb, m: Actor, id: string, title: string): Promise<"ok" | "not_found" | "invalid"> {
  const clean = conversationTitle(title);
  if (clean === null) return "invalid";
  if (!isUuid(id)) return "not_found";
  const r = await db.asMember(m.userId, (q) =>
    q.query("update public.conversations set title = $3 where id = $1 and workspace_id = $2 returning id", [id, m.firmId, clean]),
  );
  return r.rows.length > 0 ? "ok" : "not_found";
}

/**
 * Files one of the member's unfiled chats on a matter they can read. The matter's wall then decides who reads it,
 * shares included. A filed chat stays on its matter (the database refuses a move): "filed". A client chat isn't filed
 * yet: "client_chat".
 */
export async function fileConversation(
  db: SpectorDb,
  m: Actor,
  id: string,
  matterId: string,
): Promise<"ok" | "not_found" | "not_allowed" | "view_only" | "filed" | "client_chat"> {
  if (!isUuid(id)) return "not_found";
  if (!isUuid(matterId)) return "not_allowed";
  try {
    return await db.asMember(m.userId, async (q) => {
      const current = (
        await q.query<{ matterId: string | null; clientId: string | null }>(
          `select matter_id::text as "matterId", client_id::text as "clientId" from public.conversations
           where id = $1 and workspace_id = $2 and private.can_read_conversation(id)`,
          [id, m.firmId],
        )
      ).rows[0];
      if (!current) return "not_found" as const;
      // A client chat isn't filed until filing knows about clients (D1): refused, never silently moved.
      if (current.clientId !== null) return "client_chat" as const;
      if (current.matterId === matterId) return "ok" as const;
      if (current.matterId !== null) return "filed" as const;
      const r = await q.query("update public.conversations set matter_id = $3 where id = $1 and workspace_id = $2 returning id", [
        id,
        m.firmId,
        matterId,
      ]);
      return r.rows.length > 0 ? ("ok" as const) : ("not_found" as const);
    });
  } catch (err) {
    // One they've shared, onto a matter they can only look at.
    if (isViewOnly(err)) return "view_only";
    // A matter the member can't read, or one that doesn't exist or is in another firm.
    if (isRlsRefusal(err) || pgCode(err) === "23503" || pgCode(err) === "23514") return "not_allowed";
    throw err;
  }
}

/** Pins or archives a chat in the member's own list (their marks only; the chat itself doesn't change). */
export async function markConversation(
  db: SpectorDb,
  m: Actor,
  id: string,
  marks: { pinned?: boolean; archived?: boolean },
): Promise<"ok" | "not_found"> {
  if (!isUuid(id)) return "not_found";
  const stamp = (v: boolean | undefined) => (v === undefined ? null : v ? "set" : "clear");
  try {
    const r = await db.asMember(m.userId, (q) =>
      q.query(
        `insert into public.conversation_marks (conversation_id, workspace_id, pinned_at, archived_at)
         select c.id, c.workspace_id,
                case when $3::text = 'set' then now() end,
                case when $4::text = 'set' then now() end
         from public.conversations c where c.id = $1 and c.workspace_id = $2
         on conflict (conversation_id, user_id) do update set
           pinned_at = case $3::text when 'set' then coalesce(public.conversation_marks.pinned_at, now())
                                     when 'clear' then null else public.conversation_marks.pinned_at end,
           archived_at = case $4::text when 'set' then coalesce(public.conversation_marks.archived_at, now())
                                       when 'clear' then null else public.conversation_marks.archived_at end
         returning conversation_id`,
        [id, m.firmId, stamp(marks.pinned), stamp(marks.archived)],
      ),
    );
    return r.rows.length > 0 ? "ok" : "not_found";
  } catch (err) {
    if (isRlsRefusal(err)) return "not_found";
    throw err;
  }
}

/** Who one of the member's own chats is shared with: the whole firm, or named members. Null when it isn't theirs. */
export interface ChatShares {
  firm: boolean;
  members: string[];
}

/** `viewOnly`: it's about a matter they can only look at, so nobody else can be given it. */
export async function conversationShares(db: SpectorDb, m: Actor, id: string): Promise<(ChatShares & { viewOnly?: true }) | null> {
  if (!isUuid(id)) return null;
  return db.asMember(m.userId, async (q) => {
    const own = await q.query<{ looks: boolean | null }>(
      `select private.views_matter_only(matter_id) as looks from public.conversations
       where id = $1 and workspace_id = $2 and private.can_read_conversation(id)`,
      [id, m.firmId],
    );
    if (own.rows.length === 0) return null;
    // Someone since removed from the firm is no longer shared with: their row is left for the next save to clear.
    const r = await q.query<{ memberId: string | null }>(
      `select member_id::text as "memberId" from public.conversation_shares
       where conversation_id = $1 and workspace_id = $2 and (member_id is null or private.is_member_of(workspace_id, member_id))
       order by created_at, id`,
      [id, m.firmId],
    );
    return {
      firm: r.rows.some((s) => s.memberId === null),
      members: r.rows.flatMap((s) => (s.memberId === null ? [] : [s.memberId])),
      ...(own.rows[0]!.looks ? { viewOnly: true as const } : {}),
    };
  });
}

/**
 * Shares one of the member's own chats with exactly `next`: the whole firm and/or named members of it (never the
 * member themselves, never anyone outside the firm). One transaction; "not_allowed" leaves the shares as they were.
 * A client chat isn't shared yet: "client_chat". Nor is one about a matter they can only look at: "view_only"; ending
 * its shares is theirs still.
 */
export async function setConversationShares(
  db: SpectorDb,
  m: Actor,
  id: string,
  next: ChatShares,
): Promise<"ok" | "not_found" | "not_allowed" | "view_only" | "client_chat"> {
  if (!isUuid(id)) return "not_found";
  const members = [...new Set(next.members)];
  if (members.some((u) => !isUuid(u) || u === m.userId)) return "not_allowed";
  try {
    return await db.asMember(m.userId, async (q) => {
      const own = await q.query<{ client: boolean }>(
        "select client_id is not null as client from public.conversations where id = $1 and workspace_id = $2 and private.can_read_conversation(id)",
        [id, m.firmId],
      );
      if (own.rows.length === 0) return "not_found" as const;
      // A client chat isn't shared until sharing knows about clients (D1).
      if (own.rows[0]!.client) return "client_chat" as const;
      // A member the chat was shared with who has since left the firm is dropped, not refused: their share is
      // cleared with the rest. Anyone else outside the firm is still refused.
      const current = await q.query<{ memberId: string; inFirm: boolean }>(
        `select member_id::text as "memberId", private.is_member_of(workspace_id, member_id) as "inFirm"
         from public.conversation_shares where conversation_id = $1 and workspace_id = $2 and member_id is not null`,
        [id, m.firmId],
      );
      const departed = new Set(current.rows.filter((r) => !r.inFirm).map((r) => r.memberId));
      const keep = members.filter((u) => !departed.has(u));
      await q.query("delete from public.conversation_shares where conversation_id = $1 and workspace_id = $2", [id, m.firmId]);
      if (next.firm) {
        await q.query("insert into public.conversation_shares (workspace_id, conversation_id, member_id) values ($1, $2, null)", [m.firmId, id]);
      }
      for (const u of keep) {
        await q.query("insert into public.conversation_shares (workspace_id, conversation_id, member_id) values ($1, $2, $3)", [m.firmId, id, u]);
      }
      return "ok" as const;
    });
  } catch (err) {
    if (isViewOnly(err)) return "view_only";
    if (isRlsRefusal(err) || pgCode(err) === "23503") return "not_allowed";
    throw err;
  }
}

/**
 * Records the clients and matters a chat's answer read (20261228000001), before the answer is given: a chat shared
 * with someone is read by them only while they can read all of these too. The chat's owner only; ids in another firm,
 * or that the owner can't read, are left out. Throws when it can't be recorded: the caller then leaves out what was read.
 */
export async function noteConversationReads(
  db: SpectorDb,
  m: Actor,
  id: string,
  read: { clients: readonly string[]; matters: readonly string[] },
): Promise<void> {
  const clients = [...new Set(read.clients)].filter(isUuid);
  const matters = [...new Set(read.matters)].filter(isUuid);
  if (clients.length === 0 && matters.length === 0) return;
  await db.asMember(m.userId, (q) =>
    q.query("select public.conversation_note_reads($1::uuid, $2::uuid[], $3::uuid[])", [id, clients, matters]),
  );
}
