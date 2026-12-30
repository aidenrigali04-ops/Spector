import "server-only";
import { isDirect, retentionScope, type ChannelKind, type NotifyLevel, type RetentionScope } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { asViewer, call, row, rows } from "@/server/sql";
import { holdOn, type Hold } from "./holds";
import { CAN_POST, DM_PEOPLE, goesOnAs, NAME, ONLY_VIEWED, type OnlyViewed } from "./names";
import { isId } from "./write";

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
  /** What it's for, when the viewer can only look at that: they read the channel, and don't post, join or manage. */
  onlyView: OnlyViewed;
  /** The viewer is in it. */
  joined: boolean;
  /** The viewer looks after it: its name, who's in it, archiving it. */
  manages: boolean;
  /** What the viewer set for it, when they're in it. */
  mine: { notify: NotifyLevel | null; muted: boolean; sectionId: string | null } | null;
  /** The viewer's read marker here, for the New line. */
  lastReadMessageId: string | null;
  /** The line of the last merge into this client's channel: the messages it brought are among the others. */
  mergedLine: string | null;
  /** The legal hold on the matter this channel belongs to: nothing in it can be deleted. */
  hold: Hold | null;
  /** After how many days messages here are deleted, and from when that began. Null keeps them forever. */
  limit: { days: number; startsAt: string } | null;
  /** The firm's limit on private channels, in days: a public one goes by it from a day after it's made private. */
  privateLimit: number | null;
  /** The group this one went on as, or the one it goes on from: each only when the viewer is in it. */
  next: string | null;
  before: string | null;
  back: BackInFirm | null;
}

/** In a direct conversation, who it was opened with and is in the firm, but isn't in it. */
export interface BackInFirm {
  names: string[];
  /** How many others it was opened with aren't in the firm, where their names aren't known: a group can't start afresh without them. */
  away: number;
  /** Everyone it was opened with but the viewer, to open it with again. */
  people: string[];
}

export async function channelView(id: string): Promise<ChannelView | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return asViewer(async (q, viewer) => {
    const c = await row<Omit<ChannelView, "members" | "memberCount" | "title" | "record" | "hold" | "limit" | "privateLimit" | "back"> & {
      fromRecord: boolean;
      clientId: string | null;
      matterId: string | null;
      clientName: string | null;
      matterName: string | null;
    }>(
      q,
      `select c.id, c.kind, c.name, c.topic, c.description, c.created_at as "createdAt", c.archived_at as "archivedAt",
              case when c.created_by = $2 then 'You' else coalesce(nullif(p.display_name, ''), p.email) end as "createdBy",
              c.client_id as "clientId", c.matter_id as "matterId", cl.name as "clientName", mt.name as "matterName", c.from_record as "fromRecord",
              ${CAN_POST} as "canPost", ${ONLY_VIEWED} as "onlyView", cm.user_id is not null as joined, cm.last_read_message_id as "lastReadMessageId",
              private.can_manage_channel(c.id) and ${ONLY_VIEWED} is null as manages,
              (select m.id from public.channel_messages m where m.channel_id = c.id and m.kind = 'merged' order by m.created_at desc, m.id desc limit 1) as "mergedLine",
              case when c.kind = 'group_dm' then (select n.id from public.channels n where n.id = ${goesOnAs("c")}) end as next,
              case when c.kind = 'group_dm' then (
                select b.id from public.channels b where b.workspace_id = c.workspace_id and b.dm_key = c.dm_key and ${goesOnAs("b")} = c.id
              ) end as before,
              case when cm.user_id is not null then json_build_object('notify', cp.notify, 'muted', coalesce(cp.muted, false), 'sectionId', cp.section_id) end as mine
       from public.channels c
       left join public.channel_members cm on cm.channel_id = c.id and cm.user_id = $2
       left join public.channel_prefs cp on cp.channel_id = c.id and cp.user_id = $2
       left join public.profiles p on p.id = c.created_by
       left join public.clients cl on cl.id = c.client_id
       left join public.matters mt on mt.id = c.matter_id
       where c.id = $1 and c.workspace_id = $3`,
      [id, viewer.id, viewer.firm.id],
    );
    if (!c) return null;
    const { clientId, matterId, clientName, matterName, fromRecord, ...rest } = c;
    const direct = isDirect(c.kind);
    // A direct message's people by name, as the sidebar has them; a channel's by when they joined.
    const there = await rows<ChannelMember & { inFirm?: boolean; inIt?: boolean }>(
      q,
      direct
        ? `select k.id, ${NAME} as name, wm.user_id is not null as "inFirm", cm.user_id is not null as "inIt"
           from public.channels c cross join ${DM_PEOPLE} left join public.profiles p on p.id = k.id
           left join public.workspace_members wm on wm.workspace_id = c.workspace_id and wm.user_id = k.id
           left join public.channel_members cm on cm.channel_id = c.id and cm.user_id = k.id
           where c.id = $1 order by 2, 1`
        : `select cm.user_id as id, ${NAME} as name from public.channel_members cm left join public.profiles p on p.id = cm.user_id
           where cm.channel_id = $1 order by cm.joined_at, cm.user_id`,
      [id],
    );
    const members = clientId || matterId ? await readersOf(q, id, there) : there.map(({ id, name }) => ({ id, name }));
    const outside = there.filter((p) => direct && !p.inIt);
    const names = outside.filter((p) => p.inFirm).map((p) => p.name);
    const back = names.length && !c.archivedAt ? { names, away: outside.length - names.length, people: there.filter((p) => p.id !== viewer.id).map((p) => p.id) } : null;
    const hold = matterId ? await holdOn(q, matterId) : null;
    const limits = await rows<{ scope: RetentionScope; days: number; startsAt: string }>(
      q,
      `select r.scope, r.days, r.starts_at as "startsAt" from public.retention_rules r where r.workspace_id = $1 and r.days is not null`,
      [viewer.firm.id],
    );
    const limitOn = (scope: RetentionScope) => limits.find((l) => l.scope === scope);
    // What was a client's is kept as long as theirs are, whoever it's for now.
    const limit = limitOn(fromRecord ? "records" : retentionScope(c.kind));
    const others = members.filter((m) => m.id !== viewer.id).map((m) => m.name);
    return {
      ...rest,
      title: direct ? (others.length ? others.join(", ") : `${viewer.name} (you)`) : `#${c.name}`,
      record: matterId
        ? { kind: "matter", id: matterId, label: matterName ?? "Matter" }
        : clientId
          ? { kind: "client", id: clientId, label: clientName ?? "Client" }
          : null,
      members,
      memberCount: members.length,
      back,
      hold,
      limit: limit ? { days: limit.days, startsAt: limit.startsAt } : null,
      privateLimit: limitOn("private")?.days ?? null,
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
    // The first of them there is: the others aren't looked for.
    return call<string | null>(
      q,
      `coalesce(
         (select c.id from public.channels c where c.id = $1::uuid and c.archived_at is null and c.workspace_id = $2),
         (select c.id from public.channels c where c.kind = 'general' and c.workspace_id = $2),
         (select s.channel_id from public.channel_sidebar s where s.workspace_id = $2 limit 1))`,
      [isId(last) ? last : null, viewer.firm.id],
    );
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
