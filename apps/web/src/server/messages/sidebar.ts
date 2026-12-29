import "server-only";
import { isDirect, type NotifyLevel, type SidebarConversation } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import { asViewer, call, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { clock } from "./history";
import { databaseReady } from "./rows";

/*
 * Messages' sidebar, read as the signed-in member through channel_sidebar: only the channels
 * they're in and may read, with unread and mention counts after their read marker, and what they set for each. Core's
 * arrangeSidebar puts them in order. Archived channels aren't here: the list of channels finds them.
 */

/** Its label is a channel's name, or the other people's names for a direct or group message ("Sam Reyes, Priya Natarajan"). */
export interface SidebarRow extends SidebarConversation {
  isPrivate: boolean;
  /** The other person in a direct message, for their presence. */
  peerId: string | null;
  /** When it notifies them, if they chose that for it. */
  notify: NotifyLevel | null;
  /** It's private, and nobody else is in it. */
  alone: boolean;
}

export interface Sidebar {
  /** What they had read when its counts were (readsMark). */
  reads: string | null;
  rows: SidebarRow[];
  /** Their own sections, in order. */
  sections: { id: string; name: string }[];
  /** The database's time just before they were read. What's said after it hasn't been shown. */
  asOf: string;
}

const sectionsOf = (q: Queryable, viewer: Viewer) =>
  rows<Sidebar["sections"][number]>(q, "select s.id, s.name from public.sidebar_sections s where s.workspace_id = $1 and s.user_id = $2 order by s.position, s.created_at", [viewer.firm.id, viewer.id]);

/** Their sections alone, for a conversation's details. */
export async function mySections(): Promise<Sidebar["sections"]> {
  return asViewer(sectionsOf);
}

/**
 * What they've read, as a mark that's another one after they read or mark unread anything: the live stream says when, and
 * a window whose counts were read with an earlier one reads them again. Null until the database can say (databaseReady).
 */
export const readsMark = async (q: Queryable, viewer: Viewer): Promise<string | null> => ((await databaseReady(q)) ? call<string>(q, "private.my_reads_mark($1)", [viewer.firm.id]) : null);

/** Read once for a page: Messages' rail and its sidebar both ask. */
export const messagesSidebar = cache(async (): Promise<Sidebar> => {
  return asViewer(async (q, viewer) => {
    const asOf = await clock(q);
    // Before the counts, so what's read in between is noticed.
    const reads = await readsMark(q, viewer);
    const found = await rows<Omit<SidebarRow, "label"> & { name: string | null; names: string[] | null }>(
      q,
      `select s.channel_id as id, s.kind, s.name, s.is_private as "isPrivate", s.unread_count as unread,
              s.mention_count as mentions, s.last_message_at as "lastMessageAt",
              s.muted, s.notify, s.section_id as "sectionId",
              (select array_agg(coalesce(nullif(p.display_name, ''), p.email, 'Former member') order by coalesce(nullif(p.display_name, ''), p.email, 'Former member'))
               from unnest(s.dm_members) u(id) left join public.profiles p on p.id = u.id) as names,
              case when s.kind = 'dm' then s.dm_members[1] end as "peerId",
              s.kind = 'private' and (select count(*) from public.channel_members m where m.channel_id = s.channel_id) < 2 as alone
       from public.channel_sidebar s
       where s.workspace_id = $1`,
      [viewer.firm.id],
    );
    return {
      reads,
      rows: found.map(({ name, names, ...r }) => ({ ...r, label: isDirect(r.kind) ? names?.join(", ") || `${viewer.name} (you)` : (name ?? "") })),
      sections: await sectionsOf(q, viewer),
      asOf,
    };
  });
});
