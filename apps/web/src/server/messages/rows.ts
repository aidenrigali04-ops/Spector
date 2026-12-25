import "server-only";
import type { MessageRow } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { call } from "@/server/sql";

/*
 * The columns of a message as the browser holds it (MessageRow), for every read: history pages, writes' results and
 * the live stream. Read as the viewer, so reactions, pins, files and tasks come through row-level security like the
 * message itself. `m` is public.channel_messages.
 */
const COLUMNS = `m.id, m.channel_id as "channelId", m.author_id as "authorId", m.author_kind as "authorKind", m.kind,
  m.body, m.body_text as "bodyText", m.client_msg_id as "clientMsgId", m.created_at as "createdAt",
  m.edited_at as "editedAt", m.deleted_at as "deletedAt", m.changed_at as "changedAt",
  coalesce((select json_agg(json_build_object('emoji', r.emoji, 'users', r.users) order by r.first)
      from (select x.emoji, array_agg(x.user_id order by x.created_at) as users, min(x.created_at) as first
            from public.message_reactions x where x.message_id = m.id group by x.emoji) r), '[]'::json) as reactions,
    exists (select 1 from public.message_pins pn where pn.message_id = m.id) as pinned,
    coalesce((select json_agg(json_build_object('id', f.id, 'name', f.name, 'mime', f.mime, 'size', f.size, 'width', f.width, 'height', f.height) order by f.created_at)
      from public.message_files f where f.message_id = m.id), '[]'::json) as files`;

const THREADS = `m.thread_parent_id as "threadParentId", m.also_in_channel as "alsoInChannel",
    case when m.also_in_channel then (select left(rt.body_text, 140) from public.channel_messages rt where rt.id = m.thread_parent_id) end as "parentText",
    m.reply_count as "replyCount", m.last_reply_at as "lastReplyAt", m.reply_authors as "replyAuthors",
    (select json_build_object('remindAt', sv.remind_at) from public.saved_messages sv
      where sv.message_id = m.id and sv.user_id = (select auth.uid()) and sv.state = 'in_progress') as saved,
    coalesce((select json_agg(json_build_object('id', t.id, 'title', t.title, 'dueAt', t.due_at, 'doneAt', t.completed_at, 'ownerId', t.assignee_id) order by tl.linked_at)
      from public.message_tasks tl join public.tasks t on t.id = tl.task_id where tl.message_id = m.id and t.deleted_at is null), '[]'::json) as tasks`;

let ready = false;

/**
 * Whether threads' tables are here. A merge is live a few minutes before its migration, and until that runs every
 * message is its conversation's own: no replies, nothing saved, no statuses and no tasks. Asked until the answer is yes.
 */
export async function threadsReady(q: Queryable): Promise<boolean> {
  return (ready ||= await call<boolean>(q, "to_regclass('public.thread_follows') is not null"));
}

export async function messageColumns(q: Queryable): Promise<string> {
  return (await threadsReady(q)) ? `${COLUMNS}, ${THREADS}` : COLUMNS;
}

/** SQL: keeps to a conversation's own messages, leaving out replies that stayed in their thread. */
export async function ownMessages(q: Queryable): Promise<string> {
  return (await threadsReady(q)) ? "and (m.thread_parent_id is null or m.also_in_channel)" : "";
}

/** Everyone a set of rows names: authors, reactors, who replied and who does a task. */
export function peopleOf(messages: Pick<MessageRow, "authorId" | "reactions" | "replyAuthors" | "tasks">[]): string[] {
  const ids = new Set<string>();
  for (const m of messages) {
    if (m.authorId) ids.add(m.authorId);
    for (const r of m.reactions ?? []) for (const u of r.users) ids.add(u);
    for (const u of m.replyAuthors ?? []) ids.add(u);
    for (const t of m.tasks ?? []) ids.add(t.ownerId);
  }
  return [...ids];
}
