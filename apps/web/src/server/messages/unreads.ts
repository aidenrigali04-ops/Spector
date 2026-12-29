import "server-only";
import type { ChannelKind, MessageRow } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { asViewer, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { authorsOf, clock, type Author } from "./history";
import { CAN_POST, ONLY_VIEWED, whereOf, type OnlyViewed } from "./names";
import { AFTER_MARK, IS_NEWS, MESSAGE_COLUMNS, OWN_MESSAGES } from "./rows";

/* All unreads: each conversation with something new for the viewer, and what's new in it, as the sidebar counts it. */

export interface UnreadPlace {
  id: string;
  kind: ChannelKind;
  /** The conversation as the viewer sees it. */
  where: string;
  unread: number;
  mentions: number;
  memberCount: number;
  canPost: boolean;
  /** Its matter or client is the viewer's to look at only. */
  onlyView: OnlyViewed;
  /** Its matter is on legal hold: nothing in it can be deleted. */
  onHold: boolean;
  matterId: string | null;
  /** More is unread in it than is here. */
  hasMore: boolean;
  /** How far they'd read in it, to go back there once it's been marked read. */
  was: string | null;
  /** Its newest message as this was read: what's said after it hasn't been here. */
  newest: string;
}

export interface UnreadConversations {
  places: UnreadPlace[];
  /** What's new in them, oldest first: the first few of each. */
  messages: MessageRow[];
  authors: Author[];
  /** The database's time just before they were read. */
  asOf: string;
  /** There are more conversations with something new. */
  more: boolean;
}

const PLACES = 20;
const EACH = 20;

/** SQL: the viewer's conversations with something new, each of `s` (channel_sidebar) with its `c`. A muted one is here for a mention alone. */
export const WITH_NEWS = `public.channel_sidebar s join public.channels c on c.id = s.channel_id
       where s.workspace_id = $2 and s.unread_count > 0 and (s.mention_count > 0 or not s.muted)`;

/** Of what's new to the viewer in these conversations: the ids of the first few in each, or of the latest few. */
export const newIn = async (q: Queryable, viewer: Viewer, channels: readonly string[], each: number, end: "first" | "latest"): Promise<string[]> =>
  channels.length
    ? (
        await rows<{ id: string }>(
          q,
          `select x.id from public.channel_members cm
           left join public.channel_messages mk on mk.id = cm.last_read_message_id
           left join public.channel_prefs cp on cp.channel_id = cm.channel_id and cp.user_id = cm.user_id
           cross join lateral (
             select m.id from public.channel_messages m
             where m.channel_id = cm.channel_id and m.kind = 'message' and m.deleted_at is null and ${OWN_MESSAGES}
               and ${IS_NEWS} and ${AFTER_MARK}
             order by ${end === "first" ? "m.created_at, m.id" : "m.created_at desc, m.id desc"} limit $3
           ) x
           where cm.user_id = $1 and cm.channel_id = any ($2::uuid[])`,
          [viewer.id, channels, each],
        )
      ).map((m) => m.id)
    : [];

/** What waits for the viewer first (direct messages, and mentions), then the rest, the latest first. */
export async function unreadConversations(): Promise<UnreadConversations> {
  return asViewer(async (q, viewer) => {
    const asOf = await clock(q);
    const found = await rows<UnreadPlace>(
      q,
      `select c.id, c.kind, ${whereOf("$1")} as where, s.unread_count as unread, s.mention_count as mentions,
              (select count(*)::int from public.channel_members n where n.channel_id = c.id) as "memberCount",
              ${CAN_POST} as "canPost", ${ONLY_VIEWED} as "onlyView", private.channel_held(c.id) as "onHold", c.matter_id as "matterId", s.unread_count > ${EACH} as "hasMore", s.last_read_message_id as was,
              (select m.id from public.channel_messages m where m.channel_id = c.id and (m.thread_parent_id is null or m.also_in_channel)
               order by m.created_at desc, m.id desc limit 1) as newest
       from ${WITH_NEWS}
       order by s.mention_count > 0 or c.kind in ('dm', 'group_dm') desc, s.last_message_at desc, c.id limit ${PLACES + 1}`,
      [viewer.id, viewer.firm.id],
    );
    const places = found.slice(0, PLACES);
    const news = await newIn(q, viewer, places.map((p) => p.id), EACH, "first");
    const messages = news.length ? await rows<MessageRow>(q, `select ${MESSAGE_COLUMNS} from public.channel_messages m where m.id = any ($1::uuid[]) order by m.created_at, m.id`, [news]) : [];
    return { places, messages, authors: await authorsOf(q, messages), asOf, more: found.length > PLACES };
  });
}
