import "server-only";
import type { MessageRow } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { asViewer, call, rows } from "@/server/sql";

/*
 * A channel's messages, read as the signed-in member: row-level security (private.can_read_channel) decides. Pages
 * are 50 messages, oldest first. `after` fills a gap after a reconnect.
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
}

const COLUMNS = `m.id, m.channel_id as "channelId", m.author_id as "authorId", m.author_kind as "authorKind", m.kind,
  m.body, m.body_text as "bodyText", m.client_msg_id as "clientMsgId", m.created_at as "createdAt",
  m.edited_at as "editedAt", m.deleted_at as "deletedAt"`;

async function authorsOf(q: Queryable, messages: MessageRow[]): Promise<Author[]> {
  const ids = [...new Set(messages.map((m) => m.authorId).filter((x): x is string => Boolean(x)))];
  if (!ids.length) return [];
  return rows<Author>(
    q,
    "select p.id, coalesce(nullif(p.display_name, ''), p.email, 'Former member') as name from public.profiles p where p.id = any($1::uuid[])",
    [ids],
  );
}

const clock = (q: Queryable) => call<string>(q, "clock_timestamp()");

/** The newest page, or the page before a message. */
export async function messagesBefore(channelId: string, beforeId: string | null, limit = PAGE): Promise<HistoryPage> {
  return asViewer(async (q, viewer) => {
    const asOf = await clock(q);
    const found = await rows<MessageRow>(
      q,
      `select ${COLUMNS} from public.channel_messages m
       where m.channel_id = $1 and m.workspace_id = $4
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

/** Everything after a message: what a reconnect missed. At most 500; past that the list reloads. */
export async function messagesAfter(channelId: string, afterId: string): Promise<HistoryPage> {
  return asViewer(async (q, viewer) => {
    const asOf = await clock(q);
    const messages = await rows<MessageRow>(
      q,
      `select ${COLUMNS} from public.channel_messages m
       where m.channel_id = $1 and m.workspace_id = $3
         and (m.created_at, m.id) > (select a.created_at, a.id from public.channel_messages a where a.id = $2::uuid)
       order by m.created_at, m.id
       limit 501`,
      [channelId, afterId, viewer.firm.id],
    );
    return { messages: messages.slice(0, 500), authors: await authorsOf(q, messages), asOf, hasOlder: messages.length > 500 };
  });
}
