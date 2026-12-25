import "server-only";
import { isDirect, retentionScope, type ChannelKind, type NotifyLevel } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { asViewer, call, row, rows } from "@/server/sql";
import { holdOn, type Hold } from "./holds";
import { DM_PEOPLE, NAME } from "./names";
import { channelsReady } from "./rows";

/*
 * One conversation's header and intro, read as the signed-in member. A channel they may not read reads as missing.
 */

export const LAST_CHANNEL_COOKIE = "spector-messages-last";

export interface ChannelMember {
  id: string;
  name: string;
}

export interface ChannelView {
  id: string;
  kind: ChannelKind;
  name: string | null;
  /** What the header says: "#name", or the other people's names. */
  title: string;
  topic: string | null;
  description: string | null;
  record: { kind: "client" | "matter"; id: string; label: string } | null;
  createdAt: string;
  /** Their name, or "You". */
  createdBy: string | null;
  archivedAt: string | null;
  /** Whoever is in it, in the order they came. In a client's or a matter's, only people who can open the record. */
  members: ChannelMember[];
  memberCount: number;
  canPost: boolean;
  /** The viewer is in it. */
  joined: boolean;
  /** The viewer looks after it: its name, who's in it, archiving it. */
  manages: boolean;
  /** Joining, adding people and the rest are in the database (channelsReady). */
  ready: boolean;
  /** What the viewer set for it, when they're in it. */
  mine: { notify: NotifyLevel | null; muted: boolean; sectionId: string | null } | null;
  /** The viewer's read marker here, for the New line. */
  lastReadMessageId: string | null;
  /** The legal hold on the matter this channel belongs to: nothing in it can be deleted. */
  hold: Hold | null;
  /** After how many days messages here are deleted, and from when that began. Null keeps them forever. */
  limit: { days: number; startsAt: string } | null;
}

export async function channelView(id: string): Promise<ChannelView | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return asViewer(async (q, viewer) => {
    const ready = await channelsReady(q);
    const c = await row<Omit<ChannelView, "members" | "memberCount" | "title" | "record" | "hold" | "limit" | "ready"> & {
      clientId: string | null;
      matterId: string | null;
      clientName: string | null;
      matterName: string | null;
    }>(
      q,
      `select c.id, c.kind, c.name, c.topic, c.description, c.created_at as "createdAt", c.archived_at as "archivedAt",
              case when c.created_by = $2 then 'You' else coalesce(nullif(p.display_name, ''), p.email) end as "createdBy",
              c.client_id as "clientId", c.matter_id as "matterId", cl.name as "clientName", mt.name as "matterName",
              private.can_post(c.id) as "canPost", cm.user_id is not null as joined, cm.last_read_message_id as "lastReadMessageId",
              ${ready ? "private.can_manage_channel(c.id)" : "false"} as manages,
              ${ready ? "case when cm.user_id is not null then json_build_object('notify', cp.notify, 'muted', coalesce(cp.muted, false), 'sectionId', cp.section_id) end" : "null"} as mine
       from public.channels c
       left join public.channel_members cm on cm.channel_id = c.id and cm.user_id = $2
       ${ready ? "left join public.channel_prefs cp on cp.channel_id = c.id and cp.user_id = $2" : ""}
       left join public.profiles p on p.id = c.created_by
       left join public.clients cl on cl.id = c.client_id
       left join public.matters mt on mt.id = c.matter_id
       where c.id = $1 and c.workspace_id = $3`,
      [id, viewer.id, viewer.firm.id],
    );
    if (!c) return null;
    const direct = isDirect(c.kind);
    // A direct message's people by name, as the sidebar has them; a channel's by when they joined.
    const there = await rows<ChannelMember>(
      q,
      direct
        ? `select k.id, ${NAME} as name from public.channels c, ${DM_PEOPLE} left join public.profiles p on p.id = k.id where c.id = $1 order by 2, 1`
        : `select cm.user_id as id, ${NAME} as name from public.channel_members cm left join public.profiles p on p.id = cm.user_id
           where cm.channel_id = $1 order by cm.joined_at, cm.user_id`,
      [id],
    );
    const members = ready && (c.clientId || c.matterId) ? await readersOf(q, id, there) : there;
    const hold = c.matterId ? await holdOn(q, c.matterId) : null;
    const limit = await row<{ days: number; startsAt: string }>(
      q,
      `select r.days, r.starts_at as "startsAt" from public.retention_rules r where r.workspace_id = $1 and r.scope = $2 and r.days is not null`,
      [viewer.firm.id, retentionScope(c.kind)],
    );
    const others = members.filter((m) => m.id !== viewer.id).map((m) => m.name);
    const { clientId, matterId, clientName, matterName, ...rest } = c;
    return {
      ...rest,
      ready,
      title: direct ? (others.length ? others.join(", ") : `${viewer.name} (you)`) : `#${c.name}`,
      record: matterId
        ? { kind: "matter", id: matterId, label: matterName ?? "Matter" }
        : clientId
          ? { kind: "client", id: clientId, label: clientName ?? "Client" }
          : null,
      members,
      memberCount: members.length,
      hold,
      limit,
    };
  });
}

/** Those of these people who can open a channel, each asked as themselves. */
export async function readersOf<T extends { id: string }>(q: Queryable, channelId: string, people: T[]): Promise<T[]> {
  const may = new Set(await call<string[]>(q, "private.channel_readers($1, $2::uuid[])", [channelId, people.map((p) => p.id)]));
  return people.filter((p) => may.has(p.id));
}

/** Where /messages lands: the last channel opened, when it's still readable and live; otherwise #firm-general. */
export async function landingChannel(last: string | undefined): Promise<string | null> {
  return asViewer(async (q, viewer) => {
    const r = await row<{ id: string }>(
      q,
      `select id from (
         select c.id, 0 as rank from public.channels c where c.id::text = $1 and c.archived_at is null and c.workspace_id = $2
         union all
         select c.id, 1 from public.channels c where c.kind = 'general' and c.workspace_id = $2
         union all
         select s.channel_id, 2 from public.channel_sidebar s where s.workspace_id = $2
       ) x order by rank limit 1`,
      [last ?? "", viewer.firm.id],
    );
    return r?.id ?? null;
  });
}

/** The channel of a client or a matter, for its record's Open channel action. */
export async function recordChannel(kind: "client" | "matter", recordId: string): Promise<string | null> {
  return asViewer(async (q, viewer) => {
    const column = kind === "client" ? "client_id" : "matter_id";
    const r = await row<{ id: string }>(q, `select id from public.channels where ${column} = $1 and workspace_id = $2`, [recordId, viewer.firm.id]);
    return r?.id ?? null;
  });
}
