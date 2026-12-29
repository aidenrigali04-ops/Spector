import "server-only";
import type { ChannelKind } from "@spector/core/messages";
import { asViewer, row, rows } from "@/server/sql";
import { readersOf } from "./channel";
import { NAME, ONLY_VIEWED } from "./names";
import type { Person } from "./panels";
import { isId } from "./write";

/* The firm's channels a page at a time, who's in one and who could be, and where one went, as the signed-in member. */

export type ChannelsShown = "all" | "mine" | "team" | "clients" | "matters" | "archived";

export interface ListedChannel {
  id: string;
  name: string;
  kind: ChannelKind;
  /** Its description, or its topic. */
  about: string | null;
  /** The client or the matter it belongs to. */
  record: string | null;
  /** How many are in it. Null for a record's channel, which is open to whoever may open the record. */
  members: number | null;
  joined: boolean;
  archived: boolean;
  /** Its client or matter is the viewer's to look at only: they read it, and can't join. */
  onlyView: boolean;
}

export interface ChannelQuery {
  words: string;
  show: ChannelsShown;
  /** The last one there is already. */
  after: { name: string; id: string } | null;
}

export interface ChannelsPage {
  channels: ListedChannel[];
  more: boolean;
}

const PAGE = 50;

/** The channels open to the viewer, by name, with those whose name begins with the words first. */
export async function findChannels({ words, show, after }: ChannelQuery, most = PAGE): Promise<ChannelsPage> {
  return asViewer(async (q, viewer) => {
    const found = await rows<Omit<ListedChannel, "onlyView">>(q, "select * from public.channel_find($1, $2, $3, $4, $5, $6)", [viewer.firm.id, words.slice(0, 200), show, after?.name ?? null, after?.id ?? null, most + 1]);
    const listed = found.slice(0, most);
    const records = listed.filter((c) => (c.kind === "client" || c.kind === "matter") && !c.joined).map((c) => c.id);
    const viewed = records.length ? await rows<{ id: string }>(q, `select c.id from public.channels c where c.id = any ($1::uuid[]) and ${ONLY_VIEWED} is not null`, [records]) : [];
    const only = new Set(viewed.map((c) => c.id));
    return { channels: listed.map((c) => ({ ...c, onlyView: only.has(c.id) })), more: found.length > most };
  });
}

export interface ChannelPerson extends Person {
  manager: boolean;
}

export interface ChannelPeople {
  /** Whoever is in it, its managers first. */
  members: ChannelPerson[];
  /** The colleagues who could be added. */
  others: Person[];
}

/** Who's in a channel, and who could be. For a client's or a matter's, only people who can open the record. */
export async function channelPeople(id: string): Promise<ChannelPeople | null> {
  if (!isId(id)) return null;
  return asViewer(async (q, viewer) => {
    const c = await row<{ kind: ChannelKind }>(q, "select c.kind from public.channels c where c.id = $1 and c.workspace_id = $2", [id, viewer.firm.id]);
    if (!c) return null;
    const firm = await rows<ChannelPerson & { joined: boolean }>(
      q,
      `select wm.user_id as id, ${NAME} as label, case when count(*) over (partition by ${NAME}) > 1 then p.email end as hint,
              cm.user_id is not null as joined, coalesce(cm.role = 'manager', false) as manager
       from public.workspace_members wm
       left join public.channel_members cm on cm.channel_id = $1 and cm.user_id = wm.user_id
       left join public.profiles p on p.id = wm.user_id
       where wm.workspace_id = $2 order by manager desc, 2, 3, 1`,
      [id, viewer.firm.id],
    );
    const there = c.kind === "client" || c.kind === "matter" ? await readersOf(q, id, firm) : firm;
    return {
      members: there.flatMap(({ joined, ...p }) => (joined ? [p] : [])),
      others: there.flatMap((p) => (p.joined ? [] : [{ id: p.id, label: p.label, hint: p.hint }])),
    };
  });
}

/** The channel a merged client's messages went to, for a link to its old one. Null when it isn't the viewer's to open. */
export async function movedTo(id: string): Promise<string | null> {
  if (!isId(id)) return null;
  return asViewer(async (q, viewer) => {
    const r = await row<{ id: string }>(q, "select r.channel_id as id from public.channel_redirects r where r.from_id = $1 and r.workspace_id = $2", [id, viewer.firm.id]);
    return r?.id ?? null;
  });
}
