import "server-only";
import { noticeText, notifies, pausedUntil, reminderText, waitingIn, type ChannelKind, type NotifyLevel } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { asViewer, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { chipsIn, withNames, type Chips } from "./chips";
import { clock } from "./history";
import { NAME, whereOf } from "./names";
import { prefsOf, quietOf } from "./prefs";
import { channelsReady } from "./rows";

/*
 * What to tell the signed-in person of outside the page, and how much waits for them. It's decided here, as them, so
 * nothing is told of that isn't theirs to read, that they've read, muted, or don't want to hear of; core's notifies
 * has the rule. Their own reminders are told of when they're due. What comes while they've paused, or outside their
 * hours, isn't told of afterwards: it's in the badges. A reminder is, for they asked for it.
 */

export interface Notice {
  /** It's told of once by this: a reminder's has its time too. */
  key: string;
  messageId: string;
  channelId: string;
  /** They asked for it, so it's told of with the conversation in front of them too. */
  reminder: boolean;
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
  /** They aren't being told of anything now: they've paused, or it's outside their hours. */
  paused: boolean;
}

/** Older than this, it isn't news: the browser was closed or asleep. A reminder still is, over a long weekend. */
const NEWS_MS = 5 * 60_000;
const DUE_MS = 4 * 24 * 60 * 60_000;
/** A burst of these is told of by its latest. */
const MOST = 5;

interface Candidate {
  id: string;
  channelId: string;
  /** Kept to its thread. */
  reply: boolean;
  text: string;
  chips: Chips;
  who: string;
  where: string;
  kind: ChannelKind;
  level: NotifyLevel | null;
  muted: boolean;
  mentioned: boolean;
  follows: boolean;
  files: string[];
}

/** SQL: the names of message `m`'s files. */
const FILES = "coalesce((select json_agg(a.name order by a.created_at, a.id) from public.message_files a where a.message_id = m.id), '[]'::json)";

/** Their reminders that came due between two times. */
const remindersDue = (q: Queryable, viewer: Viewer, from: string, to: string) =>
  rows<Pick<Candidate, "id" | "channelId" | "text" | "chips" | "who" | "where" | "kind" | "files"> & { at: string; note: boolean }>(
    q,
    `select m.id, m.channel_id as "channelId", s.remind_at as at, m.body_text as text, ${chipsIn("m.body")} as chips,
            case when m.author_id is null then 'Spector' when m.author_id = $1 then 'You' else ${NAME} end as who,
            ${whereOf("$1")} as where, c.kind, c.kind = 'dm' and c.dm_key = $1::uuid::text as note, ${FILES} as files
     from public.saved_messages s join public.channel_messages m on m.id = s.message_id and m.deleted_at is null
     join public.channels c on c.id = m.channel_id left join public.profiles p on p.id = m.author_id
     where s.user_id = $1 and s.workspace_id = $2 and s.state = 'in_progress' and s.remind_at > $3::timestamptz and s.remind_at <= $4::timestamptz
     order by s.remind_at desc limit ${MOST}`,
    [viewer.id, viewer.firm.id, from, to],
  );

const later = (a: string, ms: number, now: string) => new Date(Math.max(Date.parse(a), Date.parse(now) - ms)).toISOString();

/** `dueSince` is for their reminders, when it's further back: the last time they weren't paused. */
export async function noticesSince(since: string | null, dueSince = since): Promise<Notices> {
  return asViewer(async (q, viewer) => {
    const now = await clock(q);
    if (!(await channelsReady(q))) return { now, waiting: 0, notices: [], paused: false };
    const all = await rows<{ kind: ChannelKind; unread: number; mentions: number; muted: boolean }>(
      q,
      "select s.kind, s.unread_count as unread, s.mention_count as mentions, s.muted from public.channel_sidebar s where s.workspace_id = $1",
      [viewer.firm.id],
    );
    const waiting = all.reduce((n, r) => n + waitingIn(r), 0);
    const paused = pausedUntil(await quietOf(q, viewer), new Date(now), viewer.firm.timezone) !== null;
    if (!since || paused) return { now, waiting, notices: [], paused };
    const prefs = await prefsOf(q, viewer);
    const found = await rows<Candidate>(
      q,
      `select * from (
         select m.id, m.channel_id as "channelId", m.thread_parent_id is not null and not m.also_in_channel as reply,
                m.body_text as text, ${chipsIn("m.body")} as chips, case when m.author_id is null then 'Spector' else ${NAME} end as who, ${whereOf("$1")} as where, c.kind,
                cp.notify as level, coalesce(cp.muted, false) as muted, coalesce(f.following, false) as follows,
                exists (select 1 from public.message_mentions x where x.message_id = m.id and (x.member_id = $1 or (x.special is not null and cm.user_id is not null))) as mentioned,
                ${FILES} as files,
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
         and case when x.reply then x.created_at > coalesce(x.thread_read_at, '-infinity')
                  else x.read_id is null or (x.created_at, x.id) > (x.read_at, x.read_id) end
       order by x.created_at, x.id limit 200`,
      [viewer.id, viewer.firm.id, later(since, NEWS_MS, now)],
    );
    const reminders = (await remindersDue(q, viewer, later(dueSince ?? since, DUE_MS, now), now)).reverse().map((m): Notice => ({
      ...{ key: `${m.id}@${m.at}`, messageId: m.id, channelId: m.channelId, reminder: true },
      ...(prefs.previews ? reminderText(withNames(m)) : { title: "Reminder", body: "It’s in Later." }),
    }));
    const messages = found
      .filter((m) => notifies(m, prefs))
      .slice(-MOST)
      .map((m): Notice => ({
        ...{ key: m.id, messageId: m.id, channelId: m.channelId, reminder: false },
        ...(prefs.previews ? noticeText(withNames(m)) : { title: "Spector", body: "You have a new message." }),
      }));
    return { now, waiting, notices: [...reminders, ...messages], paused };
  });
}
