import "server-only";
import type { MessageRow } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { asViewer, call, rows } from "@/server/sql";
import { messageColumns, peopleOf } from "./rows";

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

const clock = (q: Queryable) => call<string>(q, "clock_timestamp()");

/** The newest page, or the page before a message. */
export async function messagesBefore(channelId: string, beforeId: string | null, limit = PAGE): Promise<HistoryPage> {
  return asViewer(async (q, viewer) => {
    const asOf = await clock(q);
    const found = await rows<MessageRow>(
      q,
      `select ${await messageColumns(q)} from public.channel_messages m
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
      `select ${await messageColumns(q)} from public.channel_messages m
       where m.channel_id = $1 and m.workspace_id = $3
         and (m.created_at, m.id) > (select a.created_at, a.id from public.channel_messages a where a.id = $2::uuid)
       order by m.created_at, m.id
       limit 501`,
      [channelId, afterId, viewer.firm.id],
    );
    return { messages: messages.slice(0, 500), authors: await authorsOf(q, messages), asOf, hasOlder: messages.length > 500 };
  });
}

const AFTER = 200;

/**
 * The page around a message, for a copied link: a few before it, and everything after it when that's near. Null when
 * the message isn't in this conversation, or the viewer may not read it: the link opens nothing.
 */
export async function messagesAround(channelId: string, messageId: string): Promise<HistoryPage | null> {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(messageId)) return null;
  return asViewer(async (q, viewer) => {
    const columns = await messageColumns(q);
    const side = (op: "<" | ">=", dir: "desc" | "asc", limit: number) =>
      rows<MessageRow>(
        q,
        `select ${columns} from public.channel_messages m
         where m.channel_id = $1 and m.workspace_id = $3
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
