import "server-only";
import type { MessageRow } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { asViewer, call, row, rows } from "@/server/sql";
import { isId } from "./write";
import { AFTER_MARK, IS_NEWS, MESSAGE_COLUMNS, OWN_MESSAGES, peopleOf } from "./rows";

/*
 * A channel's messages, read as the signed-in member: row-level security (private.can_read_channel) decides. Pages
 * are 50 messages, oldest first, without the replies kept to their threads (threads.ts reads those).
 */

export const PAGE = 50;

export interface Author {
  id: string;
  name: string;
}

export interface HistoryPage {
  messages: MessageRow[];
  authors: Author[];
  /** The database's time just before the page was read. What changes after it is the live stream's to bring. */
  asOf: string;
  /** True when older messages remain above this page. */
  hasOlder: boolean;
  /** True when this page was opened at an old message and newer ones follow it. */
  hasNewer?: boolean;
}

export async function authorsOf(q: Queryable, messages: MessageRow[]): Promise<Author[]> {
  const ids = peopleOf(messages);
  if (!ids.length) return [];
  return rows<Author>(
    q,
    "select p.id, coalesce(nullif(p.display_name, ''), p.email, 'Former member') as name from public.profiles p where p.id = any($1::uuid[])",
    [ids],
  );
}

export const clock = (q: Queryable) => call<string>(q, "clock_timestamp()");

/** The newest page, or the page before a message. */
export async function messagesBefore(channelId: string, beforeId: string | null, limit = PAGE): Promise<HistoryPage> {
  return asViewer(async (q, viewer) => {
    const asOf = await clock(q);
    const found = await rows<MessageRow>(
      q,
      `select ${MESSAGE_COLUMNS} from public.channel_messages m
       where m.channel_id = $1 and m.workspace_id = $4 and ${OWN_MESSAGES}
         and ($2::uuid is null or (m.created_at, m.id) < (select b.created_at, b.id from public.channel_messages b where b.id = $2::uuid))
       order by m.created_at desc, m.id desc
       limit $3`,
      [channelId, beforeId, limit + 1, viewer.firm.id],
    );
    const hasOlder = found.length > limit;
    const messages = found.slice(0, limit).reverse();
    return { messages, authors: await authorsOf(q, messages), asOf, hasOlder };
  });
}

const AFTER = 200;

/**
 * The page around a message, for a copied link: a few before it, and everything after it when that's near. Null when
 * the message isn't in this conversation, or the viewer may not read it: the link opens nothing.
 */
export async function messagesAround(channelId: string, messageId: string): Promise<HistoryPage | null> {
  return asViewer(async (q, viewer) => {
    const side = (op: "<" | ">=", dir: "desc" | "asc", limit: number) =>
      rows<MessageRow>(
        q,
        `select ${MESSAGE_COLUMNS} from public.channel_messages m
         where m.channel_id = $1 and m.workspace_id = $3 and ${OWN_MESSAGES}
           and (m.created_at, m.id) ${op} (select a.created_at, a.id from public.channel_messages a where a.id = $2::uuid and a.channel_id = $1)
         order by m.created_at ${dir}, m.id ${dir} limit $4`,
        [channelId, messageId, viewer.firm.id, limit],
      );
    const asOf = await clock(q);
    const after = await side(">=", "asc", AFTER + 1);
    if (!after.length) return null;
    const before = await side("<", "desc", PAGE / 2 + 1);
    const messages = [...before.slice(0, PAGE / 2).reverse(), ...after.slice(0, AFTER)];
    return { messages, authors: await authorsOf(q, messages), asOf, hasOlder: before.length > PAGE / 2, hasNewer: after.length > AFTER };
  });
}

/** What's new to someone in a conversation: the first message of it, when that came, and how many there are. */
export interface Unread {
  id: string;
  at: string;
  count: number;
}

/**
 * What the viewer hasn't read in a conversation they're in, counted as the sidebar does. Null when there's nothing. A
 * message of their own that they marked it unread from is where it begins.
 */
export async function unreadIn(channelId: string): Promise<Unread | null> {
  return asViewer((q, viewer) =>
    row<Unread>(
      q,
      `select (array_agg(m.id order by m.created_at, m.id))[1] as id, min(m.created_at) as at,
              greatest(count(*) filter (where m.author_id is distinct from cm.user_id), 1)::int as count
       from public.channel_members cm
       left join public.channel_messages mk on mk.id = cm.last_read_message_id
       left join public.channel_prefs cp on cp.channel_id = cm.channel_id and cp.user_id = cm.user_id
       join public.channel_messages m on m.channel_id = cm.channel_id and m.kind = 'message' and m.deleted_at is null and ${OWN_MESSAGES}
         and ${IS_NEWS} and ${AFTER_MARK}
       where cm.channel_id = $1 and cm.user_id = $2 and cm.workspace_id = $3
       having count(*) > 0`,
      [channelId, viewer.id, viewer.firm.id],
    ),
  );
}

/**
 * Where a link to a message leads: its place in the conversation (its thread's first message, for a reply that stayed
 * in the thread), and that thread. Null when it isn't in this conversation, or isn't the viewer's to read.
 */
export async function placeOf(channelId: string, messageId: string): Promise<{ at: string; thread: string | null } | null> {
  if (!isId(messageId)) return null;
  return asViewer((q, viewer) =>
    row(
      q,
      `select case when m.also_in_channel then m.id else coalesce(m.thread_parent_id, m.id) end as at, m.thread_parent_id as thread
       from public.channel_messages m where m.id = $1 and m.channel_id = $2 and m.workspace_id = $3`,
      [messageId, channelId, viewer.firm.id],
    ),
  );
}
