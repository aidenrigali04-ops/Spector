import "server-only";
import { mergeActivity, type ActivityItem, type ActivityKind, type MessageRow } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import { asViewer, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { authorsOf, type Author } from "./history";
import { whereOf } from "./names";
import { MESSAGE_COLUMNS } from "./rows";

/*
 * Activity: what's the signed-in person's to know, read from the messages themselves as them, so nothing here
 * outlives their access. Mentions, the latest reply in each thread they follow, reactions to what they wrote, being
 * added to a channel, and reminders whose time has come.
 */

const EACH = 50;
const BACK = "interval '90 days'";

interface Found {
  kind: ActivityKind;
  id: string;
  at: string;
  unread: boolean;
  who: string[];
  emoji: string[] | null;
}

/** When they last looked at Activity. Someone who never has is up to date with what came before they joined. */
const SEEN = `coalesce((select mp.activity_seen_at from public.message_prefs mp where mp.workspace_id = $2 and mp.user_id = $1),
  (select wm.created_at from public.workspace_members wm where wm.workspace_id = $2 and wm.user_id = $1))`;

/** What happened, newest first within each kind; with `unseen`, only since they last looked. */
async function found(q: Queryable, viewer: Viewer, unseen: boolean): Promise<Found[]> {
  const since = unseen ? "seen.at" : `now() - ${BACK}`;
  const each = [
    // @here and @channel reach the people in a channel; a mention by name, anyone who may read it.
    `select 'mention' as kind, m.id, m.created_at as at, array[m.author_id] as who, null::text[] as emoji,
            m.created_at > seen.at and case when m.thread_parent_id is null or m.also_in_channel
              then mk.id is null or (m.created_at, m.id) > (mk.created_at, mk.id)
              else m.created_at > coalesce(f.last_read_at, '-infinity') end as unread
     from (
       select mm.message_id from public.message_mentions mm where mm.member_id = $1 and mm.workspace_id = $2
       union
       select mm.message_id from public.channel_members cm join public.message_mentions mm on mm.channel_id = cm.channel_id and mm.special is not null
       where cm.user_id = $1 and cm.workspace_id = $2
     ) x
     join public.channel_messages m on m.id = x.message_id
     left join public.channel_members cm on cm.channel_id = m.channel_id and cm.user_id = $1
     left join public.channel_messages mk on mk.id = cm.last_read_message_id
     left join public.thread_follows f on f.parent_id = m.thread_parent_id and f.user_id = $1, seen
     where m.author_id is distinct from $1 and m.deleted_at is null and m.created_at > ${since}`,
    `select 'thread', r.id, r.created_at, array[r.author_id], null::text[], r.created_at > seen.at and r.created_at > f.last_read_at
     from public.thread_follows f
     join public.channel_messages p on p.id = f.parent_id
     cross join lateral (
       select m.id, m.created_at, m.author_id from public.channel_messages m
       where m.thread_parent_id = p.id and m.kind = 'message' and m.deleted_at is null and m.author_id <> $1
       order by m.created_at desc, m.id desc limit 1
     ) r, seen
     where f.user_id = $1 and f.workspace_id = $2 and f.following and p.last_reply_at > ${since} and r.created_at > ${since}`,
    `select 'reaction', m.id, max(r.created_at), array_agg(r.user_id order by r.created_at desc), array_agg(r.emoji order by r.created_at desc), max(r.created_at) > seen.at
     from public.channel_messages m join public.message_reactions r on r.message_id = m.id, seen
     where m.author_id = $1 and m.workspace_id = $2 and m.deleted_at is null and r.user_id <> $1 and m.created_at > now() - ${BACK}
     group by m.id, seen.at having max(r.created_at) > ${since}`,
    // The channel's line about it, while they're in the channel.
    `select 'added', m.id, m.created_at, array[(m.body ->> 'by')::uuid], null::text[], m.created_at > seen.at
     from public.channel_messages m join public.channel_members cm on cm.channel_id = m.channel_id and cm.user_id = $1, seen
     where m.author_id = $1 and m.workspace_id = $2 and m.kind = 'joined' and m.body ->> 'by' is not null and m.created_at > ${since}`,
    `select 'reminder', s.message_id, s.remind_at, '{}'::uuid[], null::text[], s.remind_at > seen.at
     from public.saved_messages s, seen
     where s.user_id = $1 and s.workspace_id = $2 and s.state = 'in_progress' and s.remind_at <= now()`,
  ];
  return rows<Found>(
    q,
    `with seen as (select ${SEEN} as at) ${each.map((sql) => `(select * from (${sql}) one (kind, id, at, who, emoji, unread) order by at desc limit ${EACH})`).join(" union all ")}`,
    [viewer.id, viewer.firm.id],
  );
}

export interface Activity {
  items: ActivityItem[];
  authors: Author[];
}

export async function activityFeed(): Promise<Activity> {
  return asViewer(async (q, viewer) => {
    const list = await found(q, viewer, false);
    if (!list.length) return { items: [], authors: [] };
    const messages = await rows<MessageRow & { where: string }>(
      q,
      `select ${MESSAGE_COLUMNS}, ${whereOf("$2")} as where
       from public.channel_messages m join public.channels c on c.id = m.channel_id where m.id = any ($1::uuid[])`,
      [[...new Set(list.map((f) => f.id))], viewer.id],
    );
    const byId = new Map(messages.map(({ where, ...m }) => [m.id, { where, message: m as MessageRow }]));
    const items = list.flatMap(({ id, kind, at, unread, who, emoji }): ActivityItem[] => {
      const there = byId.get(id);
      return there ? [{ kind, at, unread, who: [...new Set(who)], ...(emoji ? { emoji: [...new Set(emoji)] } : {}), ...there }] : [];
    });
    return { items: mergeActivity(items), authors: await authorsOf(q, messages) };
  });
}

export interface Badges {
  /** Threads they follow with a reply they haven't read. */
  threads: number;
  /** Mentions and due reminders they haven't seen: a number on Activity. */
  activity: number;
  /** Replies, reactions or channels they were added to that they haven't seen: a dot on it. */
  more: boolean;
  /** Reminders whose time has come, for Later. */
  due: number;
}

/** Read once for a page: Messages' rail and its sidebar both ask. */
export const badges = cache(async (): Promise<Badges> => {
  return asViewer(async (q, viewer) => {
    const news = (await found(q, viewer, true)).filter((f) => f.unread);
    const loud = news.filter((f) => f.kind === "mention" || f.kind === "reminder");
    const [n] = await rows<{ threads: number; due: number }>(
      q,
      `select (select count(*)::int from public.thread_follows f where f.user_id = $1 and f.workspace_id = $2 and f.following and exists (
                 select 1 from public.channel_messages m where m.thread_parent_id = f.parent_id and m.created_at > f.last_read_at
                   and m.kind = 'message' and m.deleted_at is null and m.author_id <> $1)) as threads,
              (select count(*)::int from public.saved_messages s where s.user_id = $1 and s.workspace_id = $2 and s.state = 'in_progress' and s.remind_at <= now()) as due`,
      [viewer.id, viewer.firm.id],
    );
    return { threads: n!.threads, due: n!.due, activity: loud.length, more: news.length > loud.length };
  });
});
