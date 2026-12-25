import "server-only";
import { noticeText, notifies, pausedUntil, waitingIn, type ChannelKind, type NotifyLevel } from "@spector/core/messages";
import { asViewer, rows } from "@/server/sql";
import { clock } from "./history";
import { NAME, whereOf } from "./names";
import { prefsOf, quietOf } from "./prefs";
import { channelsReady } from "./rows";

/*
 * What to tell the signed-in person of outside the page, and how much waits for them. It's decided here, as them, so
 * nothing is told of that isn't theirs to read, that they've read, muted, or don't want to hear of; core's notifies
 * has the rule. What comes while they've paused isn't told of afterwards: it's in the badges.
 */

export interface Notice {
  id: string;
  channelId: string;
  /** The thread it's in, when the conversation doesn't show it. */
  threadId: string | null;
  title: string;
  body: string;
}

export interface Notices {
  /** The database's time just before this was read, to ask from the next time. */
  now: string;
  /** Unread direct messages, and mentions. */
  waiting: number;
  /** What came since the time asked for, oldest first. */
  notices: Notice[];
}

/** Older than this, it isn't news: the browser was closed or asleep. */
const NEWS_MS = 5 * 60_000;
/** A burst of these is told of by its latest. */
const MOST = 5;

interface Candidate {
  id: string;
  channelId: string;
  threadId: string | null;
  text: string;
  who: string;
  where: string;
  kind: ChannelKind;
  level: NotifyLevel | null;
  muted: boolean;
  mentioned: boolean;
  follows: boolean;
  files: string[];
}

export async function noticesSince(since: string | null): Promise<Notices> {
  return asViewer(async (q, viewer) => {
    const now = await clock(q);
    if (!(await channelsReady(q))) return { now, waiting: 0, notices: [] };
    const all = await rows<{ kind: ChannelKind; unread: number; mentions: number; muted: boolean }>(
      q,
      "select s.kind, s.unread_count as unread, s.mention_count as mentions, s.muted from public.channel_sidebar s where s.workspace_id = $1",
      [viewer.firm.id],
    );
    const waiting = all.reduce((n, r) => n + waitingIn(r), 0);
    if (!since || pausedUntil(await quietOf(q, viewer), new Date(now), viewer.firm.timezone)) return { now, waiting, notices: [] };
    const prefs = await prefsOf(q, viewer);
    const from = new Date(Math.max(Date.parse(since), Date.parse(now) - NEWS_MS)).toISOString();
    const found = await rows<Candidate>(
      q,
      `select * from (
         select m.id, m.channel_id as "channelId", case when m.thread_parent_id is not null and not m.also_in_channel then m.thread_parent_id end as "threadId",
                m.body_text as text, case when m.author_id is null then 'Spector' else ${NAME} end as who, ${whereOf("$1")} as where, c.kind,
                cp.notify as level, coalesce(cp.muted, false) as muted, coalesce(f.following, false) as follows,
                exists (select 1 from public.message_mentions x where x.message_id = m.id and (x.member_id = $1 or (x.special is not null and cm.user_id is not null))) as mentioned,
                coalesce((select json_agg(a.name order by a.created_at, a.id) from public.message_files a where a.message_id = m.id), '[]'::json) as files,
                m.created_at, cm.user_id is not null as joined, mk.id as read_id, mk.created_at as read_at, f.last_read_at as thread_read_at
         from public.channel_messages m
         join public.channels c on c.id = m.channel_id and c.archived_at is null
         left join public.profiles p on p.id = m.author_id
         left join public.channel_members cm on cm.channel_id = m.channel_id and cm.user_id = $1
         left join public.channel_messages mk on mk.id = cm.last_read_message_id
         left join public.channel_prefs cp on cp.channel_id = m.channel_id and cp.user_id = $1
         left join public.thread_follows f on f.parent_id = m.thread_parent_id and f.user_id = $1
         where m.workspace_id = $2 and m.changed_at > $3::timestamptz and m.created_at > $3::timestamptz
           and m.kind = 'message' and m.deleted_at is null and m.author_id is distinct from $1
       ) x
       where (x.joined or x.mentioned or x.follows)
         and case when x."threadId" is null then x.read_id is null or (x.created_at, x.id) > (x.read_at, x.read_id)
                  else x.created_at > coalesce(x.thread_read_at, '-infinity') end
       order by x.created_at, x.id limit 200`,
      [viewer.id, viewer.firm.id, from],
    );
    const notices = found
      .filter((m) => notifies({ ...m, reply: m.threadId !== null }, prefs))
      .slice(-MOST)
      .map(({ id, channelId, threadId, ...m }) => ({
        ...{ id, channelId, threadId },
        ...(prefs.previews ? noticeText({ ...m, reply: threadId !== null }) : { title: "Spector", body: "You have a new message." }),
      }));
    return { now, waiting, notices };
  });
}
