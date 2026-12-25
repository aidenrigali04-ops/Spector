import "server-only";
import type { Queryable } from "@spector/db";
import { call } from "@/server/sql";

/*
 * The columns of a message as the browser holds it (MessageRow), for every read: history pages, writes' results and
 * the live stream. Read as the viewer, so reactions, pins and files come through row-level security like the
 * message itself. `m` is public.channel_messages.
 */
const COLUMNS = `m.id, m.channel_id as "channelId", m.author_id as "authorId", m.author_kind as "authorKind", m.kind,
  m.body, m.body_text as "bodyText", m.client_msg_id as "clientMsgId", m.created_at as "createdAt",
  m.edited_at as "editedAt", m.deleted_at as "deletedAt", m.changed_at as "changedAt"`;

const PARTS = `coalesce((select json_agg(json_build_object('emoji', r.emoji, 'users', r.users) order by r.first)
      from (select x.emoji, array_agg(x.user_id order by x.created_at) as users, min(x.created_at) as first
            from public.message_reactions x where x.message_id = m.id group by x.emoji) r), '[]'::json) as reactions,
    exists (select 1 from public.message_pins pn where pn.message_id = m.id) as pinned,
    coalesce((select json_agg(json_build_object('id', f.id, 'name', f.name, 'mime', f.mime, 'size', f.size, 'width', f.width, 'height', f.height) order by f.created_at)
      from public.message_files f where f.message_id = m.id), '[]'::json) as files`;

let ready = false;

/**
 * Whether the composer's tables are here. A merge is live a few minutes before its migrations, and until they run a
 * message has no reactions, pin or files, and no draft is kept. Asked until the answer is yes.
 */
export async function composerReady(q: Queryable): Promise<boolean> {
  return (ready ||= await call<boolean>(q, "to_regclass('public.message_files') is not null"));
}

export async function messageColumns(q: Queryable): Promise<string> {
  return (await composerReady(q)) ? `${COLUMNS}, ${PARTS}` : COLUMNS;
}

/** Everyone a set of rows names: authors and reactors. */
export function peopleOf(messages: { authorId: string | null; reactions?: { users: string[] }[] }[]): string[] {
  const ids = new Set<string>();
  for (const m of messages) {
    if (m.authorId) ids.add(m.authorId);
    for (const r of m.reactions ?? []) for (const u of r.users) ids.add(u);
  }
  return [...ids];
}
