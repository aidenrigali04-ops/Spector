import "server-only";
import type { MessageRow } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { call } from "@/server/sql";
import { chipsIn, recordsIn } from "./chips";

/*
 * The columns of a message as the browser holds it (MessageRow), for every read: history pages, writes' results and
 * the live stream. Read as the viewer, so reactions, pins, files, tasks and the names of the records its chips are for
 * come through row-level security like the message itself. `m` is public.channel_messages.
 */
export const MESSAGE_COLUMNS = `m.id, m.channel_id as "channelId", m.author_id as "authorId", m.author_kind as "authorKind", m.kind,
  m.body, m.body_text as "bodyText", m.client_msg_id as "clientMsgId", m.created_at as "createdAt",
  m.edited_at as "editedAt", m.deleted_at as "deletedAt", m.changed_at as "changedAt",
  coalesce((select json_agg(json_build_object('emoji', r.emoji, 'users', r.users) order by r.first)
      from (select x.emoji, array_agg(x.user_id order by x.created_at) as users, min(x.created_at) as first
            from public.message_reactions x where x.message_id = m.id group by x.emoji) r), '[]'::json) as reactions,
    exists (select 1 from public.message_pins pn where pn.message_id = m.id) as pinned,
    coalesce((select json_agg(json_build_object('id', f.id, 'name', f.name, 'mime', f.mime, 'size', f.size, 'width', f.width, 'height', f.height) order by f.created_at)
      from public.message_files f where f.message_id = m.id), '[]'::json) as files,
    m.thread_parent_id as "threadParentId", m.also_in_channel as "alsoInChannel",
    case when m.also_in_channel then (select left(rt.body_text, 140) from public.channel_messages rt where rt.id = m.thread_parent_id) end as "parentText",
    case when m.also_in_channel then (select ${chipsIn("rt.body")} from public.channel_messages rt where rt.id = m.thread_parent_id) end as "parentChips",
    m.reply_count as "replyCount", m.last_reply_at as "lastReplyAt", m.reply_authors as "replyAuthors",
    (select json_build_object('remindAt', sv.remind_at) from public.saved_messages sv
      where sv.message_id = m.id and sv.user_id = (select auth.uid()) and sv.state = 'in_progress') as saved,
    coalesce((select json_agg(json_build_object('id', t.id, 'title', t.title, 'dueAt', t.due_at, 'doneAt', t.completed_at, 'ownerId', t.assignee_id) order by tl.linked_at)
      from public.message_tasks tl join public.tasks t on t.id = tl.task_id where tl.message_id = m.id and t.deleted_at is null), '[]'::json) as tasks,
    ${recordsIn("m.body")} as records`;

/** SQL: keeps to a conversation's own messages, leaving out replies that stayed in their thread. */
export const OWN_MESSAGES = "(m.thread_parent_id is null or m.also_in_channel)";

/**
 * SQL: message `m` came after the one its reader had read to, `mk` (a left join). The first line has the index start
 * there, which row-level security allows of a case and not of a coalesce.
 */
export const AFTER_MARK = `m.created_at >= case when mk.id is null then '-infinity'::timestamptz else mk.created_at end
  and (mk.id is null or (m.created_at, m.id) > (mk.created_at, mk.id))`;

/**
 * SQL: message `m` is news to the reader `cm`: someone else's, or one of their own that they marked the conversation
 * unread from (in `cp`, a left join on what they set for it). It's read by way of JSON because the column comes with this
 * release's migration, which runs a few minutes after the merge is live.
 */
export const IS_NEWS = "(m.author_id is distinct from cm.user_id or m.id = (to_jsonb(cp) ->> 'unread_from')::uuid)";

let ready = false;

/**
 * Whether the database has what this release added (private.message_badges is part of it). A merge is live a few minutes
 * before its migration: until that runs Activity says it's on its way, the rail has no numbers, and a search finds no
 * channels by their names. Asked until the answer is yes.
 */
export async function databaseReady(q: Queryable): Promise<boolean> {
  return (ready ||= await call<boolean>(q, "to_regprocedure('private.message_badges(uuid)') is not null"));
}

/** Everyone a set of rows names: authors, whoever added or removed someone, reactors, who replied and who does a task. */
export function peopleOf(messages: Pick<MessageRow, "authorId" | "body" | "reactions" | "replyAuthors" | "tasks">[]): string[] {
  const ids = new Set<string>();
  for (const m of messages) {
    if (m.authorId) ids.add(m.authorId);
    if (m.body.by) ids.add(m.body.by);
    for (const r of m.reactions ?? []) for (const u of r.users) ids.add(u);
    for (const u of m.replyAuthors ?? []) ids.add(u);
    for (const t of m.tasks ?? []) ids.add(t.ownerId);
  }
  return [...ids];
}
