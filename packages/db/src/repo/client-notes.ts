import type { Queryable, SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isViewOnly, type Actor } from "./errors";

/**
 * Client notes added from a chat (20261223002100) and the client context chats receive. A note from a chat is an
 * ordinary `activities` note that names its chat and answer. Every read and write runs as the member, so RLS on
 * activities, matters and conversations keeps walls and shares: a client, matter or chat the member can't see
 * answers the same as one that doesn't exist.
 */

/** The client context a chat receives: at most this many notes... */
export const CLIENT_CONTEXT_NOTES_MAX = 20;
/** ...and this many characters in all. */
export const CLIENT_CONTEXT_CHARS_MAX = 8_000;
/** The database's limits on a note. */
export const CLIENT_NOTE_BODY_MAX = 20_000;
export const CLIENT_NOTE_TITLE_MAX = 200;

export interface ClientNoteFromChat {
  clientId: string;
  title: string | null;
  body: string;
  conversationId: string;
  messageId: string;
}

/**
 * Adds a note to a client from an answer in a chat. When the chat is on one of that client's matters, the note is
 * filed on the matter too, so a walled matter's words stay behind its wall. `not_allowed` covers everything
 * refused: a client or chat the member can't see, a message from another chat, an empty or overlong note. A client or
 * matter they can only look at is thrown, in the database's words.
 */
export async function addClientNoteFromChat(db: SpectorDb, m: Actor, input: ClientNoteFromChat): Promise<"ok" | "not_allowed"> {
  const body = input.body.trim();
  const title = input.title?.trim() || null;
  if (![input.clientId, input.conversationId, input.messageId].every(isUuid)) return "not_allowed";
  if (body === "" || body.length > CLIENT_NOTE_BODY_MAX || (title !== null && title.length > CLIENT_NOTE_TITLE_MAX)) return "not_allowed";
  try {
    const r = await db.asMember(m.userId, (q) =>
      q.query<{ id: string }>(
        `insert into public.activities (workspace_id, kind, client_id, matter_id, title, body, source_conversation_id, source_message_id)
         values ($1, 'note', $2,
           (select c.matter_id from public.conversations c join public.matters mt on mt.id = c.matter_id
            where c.id = $5 and c.workspace_id = $1 and mt.client_id = $2),
           $3, $4, $5, $6)
         returning id`,
        [m.firmId, input.clientId, title, body, input.conversationId, input.messageId],
      ),
    );
    return r.rows.length > 0 ? "ok" : "not_allowed";
  } catch (err) {
    if (isViewOnly(err)) throw err;
    // RLS (42501), the source check (42501, 23514) and a key in another firm (23503) all read as not allowed.
    return "not_allowed";
  }
}

/**
 * The client context for a chat on `matterId`: the client's pinned note, then the notes added from chats, newest
 * first, at most CLIENT_CONTEXT_NOTES_MAX notes and CLIENT_CONTEXT_CHARS_MAX characters. A note that would pass the
 * character cap is cut with an ellipsis when enough room is left, and nothing after it is given. Empty when the
 * member can't read the matter.
 */
export async function clientContextFor(db: SpectorDb, m: Actor, matterId: string): Promise<string[]> {
  if (!isUuid(matterId)) return [];
  return db.asMember(m.userId, (q) => clientContextIn(q, m, matterId));
}

/** `clientContextFor` inside a member transaction already open (`buildChatContext`). */
export async function clientContextIn(q: Queryable, m: Actor, matterId: string): Promise<string[]> {
  if (!isUuid(matterId)) return [];
  const client = (await q.query<{ id: string }>(`select client_id::text as id from public.matters where id = $1 and workspace_id = $2`, [matterId, m.firmId]))
    .rows[0]?.id;
  if (!client) return [];
  const pinned = (
    await q.query<{ id: string; title: string | null; body: string }>(
      `select a.id::text as id, a.title, a.body from public.record_pins p
       join public.activities a on a.id = p.activity_id and a.workspace_id = p.workspace_id
       where p.object = 'client' and p.record_id = $1 and p.workspace_id = $2 and a.deleted_at is null and a.kind = 'note'`,
      [client, m.firmId],
    )
  ).rows;
  const fromChats = (
    await q.query<{ id: string; title: string | null; body: string }>(
      `select a.id::text as id, a.title, a.body from public.activities a
       where a.client_id = $1 and a.workspace_id = $2 and a.kind = 'note' and a.deleted_at is null
         and a.source_conversation_id is not null and not (a.id = any($3::uuid[]))
       order by a.occurred_at desc, a.id desc
       limit $4`,
      [client, m.firmId, pinned.map((p) => p.id), CLIENT_CONTEXT_NOTES_MAX],
    )
  ).rows;
  const rows = [...pinned, ...fromChats].slice(0, CLIENT_CONTEXT_NOTES_MAX);
  return capNotes(rows.map((r) => (r.title ? `${r.title}\n${r.body}` : r.body)));
}

/** The smallest piece of a note worth giving once the character cap cuts it. */
const MIN_CUT = 200;

function capNotes(notes: string[]): string[] {
  const out: string[] = [];
  let left = CLIENT_CONTEXT_CHARS_MAX;
  for (const n of notes) {
    if (n.length <= left) {
      out.push(n);
      left -= n.length;
      continue;
    }
    if (left >= MIN_CUT) out.push(`${n.slice(0, left - 1)}…`);
    break;
  }
  return out;
}
