import "server-only";
import { cache } from "react";
import { asViewer, rows } from "@/server/sql";

/*
 * Messages' sidebar, read as the signed-in member through channel_sidebar (security invoker): only the channels
 * they're in and may read, with unread and mention counts after their read marker. Channels are A to Z; direct
 * and group messages by their latest message. Archived channels aren't here (Slice 4's browser finds them).
 */

export type ChannelKind = "general" | "client" | "matter" | "open" | "private" | "dm" | "group_dm";

export interface SidebarRow {
  id: string;
  kind: ChannelKind;
  /** A channel's name, or the other people's names for a direct or group message ("Sam Reyes, Priya Natarajan"). */
  label: string;
  isPrivate: boolean;
  unread: number;
  mentions: number;
  lastMessageAt: string | null;
  /** The other person in a direct message, for their presence. */
  peerId: string | null;
}

export interface Sidebar {
  channels: SidebarRow[];
  direct: SidebarRow[];
}

export const isDirect = (kind: ChannelKind) => kind === "dm" || kind === "group_dm";

/** Read once for a page: Messages' rail and its sidebar both ask. */
export const messagesSidebar = cache(async (): Promise<Sidebar> => {
  return asViewer(async (q, viewer) => {
    const all = await rows<SidebarRow & { names: string[] | null }>(
      q,
      `select s.channel_id as id, s.kind, s.name, s.is_private as "isPrivate", s.unread_count as unread,
              s.mention_count as mentions, s.last_message_at as "lastMessageAt",
              (select array_agg(coalesce(nullif(p.display_name, ''), p.email, 'Former member') order by coalesce(nullif(p.display_name, ''), p.email, 'Former member'))
               from unnest(s.dm_members) u(id) left join public.profiles p on p.id = u.id) as names,
              case when s.kind = 'dm' then s.dm_members[1] end as "peerId"
       from public.channel_sidebar s
       where s.workspace_id = $1`,
      [viewer.firm.id],
    );
    const direct = (r: (typeof all)[number]) => isDirect(r.kind);
    const label = (r: (typeof all)[number] & { name?: string | null }) =>
      direct(r) ? (r.names?.length ? r.names.join(", ") : `${viewer.name} (you)`) : (r.name ?? "");
    const shaped = all.map(({ names, ...r }) => ({ ...r, label: label({ ...r, names } as never) }));
    return {
      channels: shaped.filter((r) => !isDirect(r.kind)).sort((a, b) => a.label.localeCompare(b.label)),
      direct: shaped
        .filter((r) => isDirect(r.kind))
        .sort((a, b) => (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? "") || a.label.localeCompare(b.label)),
    };
  });
});
