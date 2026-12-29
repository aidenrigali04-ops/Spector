import "server-only";
import { mergeActivity, type ActivityItem, type ActivityKind, type MessageRow } from "@spector/core/messages";
import { cache } from "react";
import { asViewer, row, rows } from "@/server/sql";
import { authorsOf, type Author } from "./history";
import { whereOf } from "./names";
import { databaseReady, MESSAGE_COLUMNS } from "./rows";

/*
 * Activity: what's the signed-in person's to know, read by the database as them (private.activity_found), so nothing
 * here outlives their access. Mentions, the latest reply in each thread they follow, reactions to what they wrote,
 * being added to a channel, and reminders whose time has come.
 */

/** The most of each kind. */
const EACH = 50;

interface Found {
  kind: ActivityKind;
  id: string;
  at: string;
  unread: boolean;
  who: string[];
  emoji: string[] | null;
}

export interface Activity {
  items: ActivityItem[];
  authors: Author[];
}

/** Null until the database can say (databaseReady). */
export async function activityFeed(): Promise<Activity | null> {
  return asViewer(async (q, viewer) => {
    if (!(await databaseReady(q))) return null;
    const list = await rows<Found>(q, "select * from private.activity_found($1, false, $2)", [viewer.firm.id, EACH]);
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

const NOTHING: Badges = { threads: 0, activity: 0, more: false, due: 0 };

/** Read once for a page: Messages' rail and its sidebar both ask. */
export const badges = cache(
  async (): Promise<Badges> => asViewer(async (q, viewer) => ((await databaseReady(q)) && (await row<Badges>(q, "select * from private.message_badges($1)", [viewer.firm.id]))) || NOTHING),
);
