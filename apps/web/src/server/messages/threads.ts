import "server-only";
import type { ChannelKind, MessageRow, Typed } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { asViewer, row, rows } from "@/server/sql";
import { authorsOf, clock, type Author } from "./history";
import { CAN_POST, ONLY_VIEWED, whereOf, type OnlyViewed } from "./names";
import { MESSAGE_COLUMNS } from "./rows";
import { isId } from "./write";

/*
 * Threads, read as the signed-in member: a thread is its first message and the replies to it, in the first message's
 * conversation, so whoever may read the one may read the other.
 */

/** How many replies a thread opens with, the newest ones. */
const REPLIES = 100;
/** How many threads the Threads view shows at a time. */
const THREADS = 15;
/** The most replies a thread shows there before it's opened up. */
const REPLIES_THERE = 20;

export interface ThreadPage {
  rootId: string;
  channelId: string;
  /** The first message, then the newest replies, oldest first. */
  messages: MessageRow[];
  authors: Author[];
  /** Whether there are replies before these. */
  hasOlder: boolean;
  /** Whether the viewer is told about new replies, and how far they've read. */
  following: boolean;
  readAt: string | null;
  draft: Typed | null;
}

const repliesTo = async (q: Queryable, rootId: string, before: string | null, limit: number) =>
  rows<MessageRow>(
    q,
    `select ${MESSAGE_COLUMNS} from public.channel_messages m
     where m.thread_parent_id = $1 and ($2::uuid is null or (m.created_at, m.id) < (select b.created_at, b.id from public.channel_messages b where b.id = $2::uuid))
     order by m.created_at desc, m.id desc limit $3`,
    [rootId, before, limit],
  );

/** A thread with its newest replies; with `through`, back to that reply and a few before it. Null when it isn't the viewer's to read. */
export async function threadPage(rootId: string, through: string | null = null): Promise<ThreadPage | null> {
  if (!isId(rootId)) return null;
  return asViewer(async (q, viewer) => {
    const root = await row<MessageRow>(
      q,
      `select ${MESSAGE_COLUMNS} from public.channel_messages m
       where m.id = $1 and m.workspace_id = $2 and m.thread_parent_id is null and m.kind = 'message'`,
      [rootId, viewer.firm.id],
    );
    if (!root) return null;
    const back = isId(through)
      ? await row<{ n: number }>(
          q,
          `select count(*)::int as n from public.channel_messages m
           where m.thread_parent_id = $1 and (m.created_at, m.id) >= (select t.created_at, t.id from public.channel_messages t where t.id = $2 and t.thread_parent_id = $1)`,
          [rootId, through],
        )
      : null;
    const limit = Math.max(REPLIES, (back?.n ?? 0) + 10);
    const replies = await repliesTo(q, rootId, null, limit + 1);
    const messages = [root, ...replies.slice(0, limit).reverse()];
    const mine = await row<Pick<ThreadPage, "following" | "readAt" | "draft">>(
      q,
      `select f.following, f.last_read_at as "readAt",
              (select json_build_object('text', d.text, 'mentions', d.mentions) from public.message_drafts d where d.user_id = $2 and d.thread_parent_id = $1) as draft
       from (select 1) one left join public.thread_follows f on f.parent_id = $1 and f.user_id = $2`,
      [rootId, viewer.id],
    );
    return {
      rootId,
      channelId: root.channelId,
      messages,
      authors: await authorsOf(q, messages),
      hasOlder: replies.length > limit,
      following: mine?.following ?? false,
      readAt: mine?.following ? mine.readAt : null,
      draft: mine?.draft ?? null,
    };
  });
}

export interface RepliesPage {
  messages: MessageRow[];
  authors: Author[];
  hasOlder: boolean;
}

/** The replies before one, a page at a time. */
export async function repliesBefore(rootId: string, before: string): Promise<RepliesPage> {
  return asViewer(async (q) => {
    const found = await repliesTo(q, rootId, before, REPLIES + 1);
    const messages = found.slice(0, REPLIES).reverse();
    return { messages, authors: await authorsOf(q, messages), hasOlder: found.length > REPLIES };
  });
}

/** A thread in the Threads view: what's new in it, and the replies just before. */
export interface FollowedThread extends Omit<ThreadPage, "messages" | "authors"> {
  /** Its conversation as the viewer sees it, and what the composer has to know of it. */
  where: string;
  kind: ChannelKind;
  memberCount: number;
  canPost: boolean;
  /** Its matter or client is the viewer's to look at only. */
  onlyView: OnlyViewed;
  /** Its matter is on legal hold: nothing in it can be deleted. */
  onHold: boolean;
  matterId: string | null;
  lastReplyAt: string;
}

export interface FollowedThreads {
  threads: FollowedThread[];
  /** Their messages, in order: each thread's first one and its replies here. */
  messages: MessageRow[];
  authors: Author[];
  /** The database's time just before they were read. */
  asOf: string;
  hasMore: boolean;
}

/** The threads the viewer follows, the latest reply first; with `before`, those whose latest reply came before it. */
export async function followedThreads(before: string | null = null): Promise<FollowedThreads> {
  return asViewer(async (q, viewer) => {
    const asOf = await clock(q);
    const found = await rows<FollowedThread & { unread: number; total: number }>(
      q,
      `select r.id as "rootId", r.channel_id as "channelId", true as following, f.last_read_at as "readAt", r.last_reply_at as "lastReplyAt",
              ${whereOf("$1")} as where, c.kind, ${CAN_POST} as "canPost", ${ONLY_VIEWED} as "onlyView", private.channel_held(c.id) as "onHold", c.matter_id as "matterId",
              (select count(*)::int from public.channel_members n where n.channel_id = c.id) as "memberCount",
              (select json_build_object('text', d.text, 'mentions', d.mentions) from public.message_drafts d where d.user_id = $1 and d.thread_parent_id = r.id) as draft,
              (select count(*)::int from public.channel_messages x where x.thread_parent_id = r.id) as total,
              (select count(*)::int from public.channel_messages x where x.thread_parent_id = r.id and x.created_at > f.last_read_at) as unread
       from public.thread_follows f
       join public.channel_messages r on r.id = f.parent_id
       join public.channels c on c.id = r.channel_id
       where f.user_id = $1 and f.workspace_id = $2 and f.following and r.reply_count > 0 and ($3::timestamptz is null or r.last_reply_at < $3::timestamptz)
       order by r.last_reply_at desc, r.id limit ${THREADS + 1}`,
      [viewer.id, viewer.firm.id, before],
    );
    const threads = found.slice(0, THREADS);
    // What's new, after the two replies before it: three at least.
    const keep = threads.map((t) => Math.min(REPLIES_THERE, Math.max(3, t.unread + 2)));
    const messages = threads.length
      ? await rows<MessageRow>(
          q,
          `select ${MESSAGE_COLUMNS} from public.channel_messages m
           where m.id in (
             select unnest($1::uuid[])
             union all
             select x.id from (
               select r.id, r.thread_parent_id, row_number() over (partition by r.thread_parent_id order by r.created_at desc, r.id desc) as n
               from public.channel_messages r where r.thread_parent_id = any ($1::uuid[])
             ) x join unnest($1::uuid[], $2::int[]) w (id, keep) on w.id = x.thread_parent_id and x.n <= w.keep
           ) order by m.created_at, m.id`,
          [threads.map((t) => t.rootId), keep],
        )
      : [];
    return {
      threads: threads.map(({ rootId, channelId, where, kind, memberCount, canPost, onlyView, onHold, matterId, lastReplyAt, following, readAt, draft, total }, i) => ({
        ...{ rootId, channelId, where, kind, memberCount, canPost, onlyView, onHold, matterId, lastReplyAt, following, readAt, draft },
        hasOlder: total > keep[i]!,
      })),
      messages,
      authors: await authorsOf(q, messages),
      asOf,
      hasMore: found.length > THREADS,
    };
  });
}
