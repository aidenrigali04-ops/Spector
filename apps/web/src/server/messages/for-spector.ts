import "server-only";
import type { RecordLink } from "@spector/core";
import { CONVERSATION_MESSAGES, daySaid, named as whoIs, saidAt, type ActionItem, type ConversationReading, type EarlierAsked, type MessageRecord, type MessageRow, type SaidMessage, type ToDo } from "@spector/core/messages";
import { firmDbFromEnv } from "@/lib/db";
import { asViewer, row, rows } from "@/server/sql";
import { chipsIn, withNames, type Chips } from "./chips";
import { clock } from "./history";
import { NAME, whereOf } from "./names";
import { MESSAGE_COLUMNS, OWN_MESSAGES } from "./rows";
import { closestTo } from "./search";
import { newIn, WITH_NEWS } from "./unreads";
import { isId } from "./write";

/*
 * A conversation as Spector is given it: read as the person asking, so it holds what they could read themselves and
 * nothing else. The names of records come through their own access too: a chip for a client they may not open says only
 * that it's a client (chips.ts). Deleted messages, and what one said before it was edited, aren't in it.
 */

export interface ForSpector {
  /** "#name", or the other people in it. */
  where: string;
  /** The person asking. */
  reader: string;
  /** What the channel is filed to: a client, or a matter and its client. */
  clientId: string | null;
  matterId: string | null;
  /** Oldest first: a thread's first message and its newest replies, or the channel's newest, replies among them. */
  messages: SaidMessage[];
  /** Whether there are older ones than these. */
  hasOlder: boolean;
  /** How many weren't read, since they name a client who declined AI use. */
  leftOut: number;
  /** The client's or matter's name, when the channel is filed to one: everyone in it may open that. */
  about: string | null;
  /** The records its chips name, by message, but the one the channel is filed to: not everyone in it may open these. */
  named: ReadonlyMap<string, readonly string[]>;
  /** When the oldest of them was said, and the database's time just before they were read. */
  from: string | null;
  asOf: string;
}

type SaidRow = { id: string; channel: string; by: string; at: string; text: string; chips: Chips; files: string[] | null; threadId: string | null };
const SAID = `select m.id, m.channel_id as channel, case when m.author_id is null then 'Spector' else ${NAME} end as by, m.created_at as at, m.body_text as text, ${chipsIn("m.body")} as chips,
              m.thread_parent_id as "threadId", (select json_agg(f.name order by f.created_at, f.id) from public.message_files f where f.message_id = m.id) as files
       from public.channel_messages m left join public.profiles p on p.id = m.author_id`;
const said = (m: SaidRow, now: Date, timeZone: string): SaidMessage => {
  const { id, by, at, text, files, threadId } = withNames(m);
  return { id, by, at: saidAt(at, now, timeZone), text, threadId, ...(files ? { files } : {}) };
};
/** SQL: the client that channel `c` is about, its matter's included. */
const CLIENT_OF = "coalesce(c.client_id, (select mt.client_id from public.matters mt where mt.id = c.matter_id))";

/**
 * Those of `messages` that name a client who said no to AI use, or something of theirs, with the replies to them.
 * Looked up with the server's own rights, as consent is (server/ai/consent.ts): a no counts even when the person asking
 * can't open that client.
 */
async function namingDeclined(firmId: string, messages: readonly Pick<SaidMessage, "id" | "threadId">[]): Promise<Set<string>> {
  if (!messages.length) return new Set();
  const ids = [...new Set(messages.flatMap((m) => [m.id, ...(m.threadId ? [m.threadId] : [])]))];
  const its = (table: string) => `(select coalesce(x.client_id, (select mt.client_id from public.matters mt where mt.id = x.matter_id)) from public.${table} x where x.id = r.record_id)`;
  const db = await firmDbFromEnv(process.env);
  if (!db) return new Set();
  const found = await db.asServer((q) =>
    rows<{ id: string }>(
      q,
      `select distinct r.message_id as id
       from public.message_records r
       join public.clients c on c.workspace_id = r.workspace_id and c.ai_consent is false and c.id = case r.kind
         when 'client' then r.record_id
         when 'matter' then (select mt.client_id from public.matters mt where mt.id = r.record_id)
         when 'document' then ${its("documents")}
         when 'event' then ${its("events")}
       end
       where r.workspace_id = $1 and r.message_id = any ($2::uuid[])`,
      [firmId, ids],
    ),
  );
  const naming = new Set(found.map((m) => m.id));
  return new Set(messages.filter((m) => naming.has(m.id) || (m.threadId && naming.has(m.threadId))).map((m) => m.id));
}

/** Null when it isn't theirs to read, or the thread isn't there or isn't in it. */
export async function conversationFor(channelId: string, threadId: string | null = null): Promise<ForSpector | null> {
  if (!isId(channelId) || (threadId !== null && !isId(threadId))) return null;
  const found = await asViewer(async (q, viewer) => {
    const asOf = await clock(q);
    const channel = await row<Pick<ForSpector, "where" | "clientId" | "matterId" | "about">>(
      q,
      `select ${whereOf("$1")} as where, ${CLIENT_OF} as "clientId", c.matter_id as "matterId",
              coalesce((select mt.name from public.matters mt where mt.id = c.matter_id), (select cl.name from public.clients cl where cl.id = c.client_id)) as about
       from public.channels c
       where c.id = $2 and c.workspace_id = $3
         and ($4::uuid is null or exists (select 1 from public.channel_messages t where t.id = $4 and t.channel_id = c.id and t.thread_parent_id is null))`,
      [viewer.id, channelId, viewer.firm.id, threadId],
    );
    if (!channel) return null;
    // A thread's first message comes first here, so the limit never leaves it out.
    const found = await rows<SaidRow>(
      q,
      `${SAID}
       where m.channel_id = $1 and m.workspace_id = $2 and m.kind = 'message' and m.deleted_at is null
         and ($3::uuid is null or m.id = $3 or m.thread_parent_id = $3)
       order by (m.id = $3) is true desc, m.created_at desc, m.id desc limit $4`,
      [channelId, viewer.firm.id, threadId, CONVERSATION_MESSAGES + 1],
    );
    const newest = found.slice(0, CONVERSATION_MESSAGES);
    const first = newest[0]?.id === threadId ? newest.splice(0, 1) : [];
    const read = [...first, ...newest.reverse()];
    const now = new Date();
    // Whoever is in a record's channel may open that record.
    const itsOwn = ({ kind, id }: MessageRecord) => (channel.matterId ? kind === "matter" && id === channel.matterId : kind === "client" && id === channel.clientId);
    return {
      ...channel,
      reader: viewer.name,
      messages: read.map((m) => said(m, now, viewer.firm.timezone)),
      hasOlder: found.length > CONVERSATION_MESSAGES,
      named: new Map(read.map((m) => [m.id, (m.chips?.records ?? []).filter((r) => !itsOwn(r)).map((r) => r.title)] as const).filter(([, names]) => names.length)),
      from: read[0]?.at ?? null,
      asOf,
      firmId: viewer.firm.id,
    };
  });
  if (!found) return null;
  const { firmId, messages, ...conversation } = found;
  const unread = await namingDeclined(firmId, messages);
  return { ...conversation, messages: messages.filter((m) => !unread.has(m.id)), leftOut: unread.size };
}

/** "Falcon acquisition" of "Matter 2026-0003 Falcon acquisition". */
const bare = (name: string) => name.replace(/^(Matter \S+|Client|People at) /, "");

/**
 * Whether an answer may be posted to the conversation it was read from. The people there could read every message it
 * rests on, but not each record those name: a chip hides its name from whoever may not open it, and an answer's plain
 * words wouldn't. Nor every one of the firm's `records` it was given: an answer that rests on one stays with the person
 * who asked, and so does one that has a record's name, or a figure or quotation, that its messages don't. The question is
 * posted with it, so the same goes for what that names, and an answer that follows one that wasn't to share isn't either.
 */
export function mayShare(
  reading: ConversationReading,
  { named, messages, about, clientId }: Pick<ForSpector, "named" | "messages" | "about" | "clientId">,
  { question, namesRecord = false, earlier = [], records = [], clientIds = [] }: {
    question: string | null;
    /** A record was picked in it with @. */
    namesRecord?: boolean;
    earlier?: readonly Pick<EarlierAsked, "kept">[];
    records?: readonly RecordLink[];
    /** Whose records those are. */
    clientIds?: readonly string[];
  },
): boolean {
  if (reading.status !== "answered" || namesRecord || earlier.some((e) => e.kept) || clientIds.some((id) => id !== clientId)) return false;
  const { points } = reading;
  if (points.some((p) => p.records?.length || (records.length && p.unsure.length) || p.from.some((m) => named.has(m.id)))) return false;
  const words = [question ?? "", ...points.map((p) => p.text)].join("\n").toLowerCase();
  const heard = [about ?? "", ...messages.map((m) => m.text)].join("\n").toLowerCase();
  const unheard = records.flatMap((r) => [bare(r.title), bare(r.of)]).filter((name) => !heard.includes(name.toLowerCase()));
  return ![...[...named.values()].flat(), ...unheard].some((name) => words.includes(name.toLowerCase()));
}

/**
 * What was found to be done, as it's offered to the person asking: who it is in the firm, the day it comes to, and the
 * messages it rests on as they are now, with the tasks already made from them. A name that two people have is nobody's.
 */
export async function asActionItems(found: readonly ToDo[], names: ForSpector["named"]): Promise<{ items: ActionItem[]; messages: MessageRow[] }> {
  if (!found.length) return { items: [], messages: [] };
  return asViewer(async (q, viewer) => {
    const messages = await rows<MessageRow>(q, `select ${MESSAGE_COLUMNS} from public.channel_messages m where m.id = any ($1::uuid[]) order by m.created_at, m.id`, [
      [...new Set(found.flatMap((t) => t.from.map((m) => m.id)))],
    ]);
    const people = await rows<{ id: string; name: string }>(
      q,
      `select wm.user_id as id, ${NAME} as name from public.workspace_members wm left join public.profiles p on p.id = wm.user_id where wm.workspace_id = $1`,
      [viewer.firm.id],
    );
    const items = found.map(({ owner, when, whenIn, ...item }): ActionItem => {
      const who = owner ? whoIs(owner, people, (p) => p.name) : [];
      const at = messages.find((m) => m.id === whenIn)?.createdAt;
      return {
        ...item,
        title: item.from.some((m) => names.has(m.id)) ? null : item.text,
        owner: who.length === 1 ? who[0]! : null,
        due: when ? { words: when, day: at ? daySaid(when, at, viewer.firm.timezone) : null } : null,
      };
    });
    return { items, messages };
  });
}

export interface NewForSpector {
  reader: string;
  places: {
    id: string;
    where: string;
    clientId: string | null;
    matterId: string | null;
    /** How many messages are new there. */
    of: number;
    /** The latest of them, oldest first, and among them what the person has said since: they may have answered already. */
    messages: SaidMessage[];
    /** Which of the messages are theirs, and not new. */
    own: string[];
  }[];
  /** Direct messages with something new, which aren't read. */
  direct: number;
  /** There are more conversations with something new than these. */
  further: boolean;
  /** How many weren't read, since they name a client who declined AI use. */
  leftOut: number;
  asOf: string;
}

/** At once: this many conversations, and the latest of what's new in each. */
const PLACES = 20;
const EACH = 100;
/** Of what they have said there since. */
const OWN = 200;

/**
 * What's new to the person asking: in their conversations as All unreads has them (muted ones for a mention alone), or in
 * one channel from message `since` on, where its New line is. Direct messages are only counted. Null when the channel isn't
 * theirs to read, or is a direct message.
 */
export async function newForSpector(at: { channel: string; since: string } | null): Promise<NewForSpector | null> {
  if (at && !(isId(at.channel) && isId(at.since))) return null;
  const news = await asViewer(async (q, viewer) => {
    const asOf = await clock(q);
    const place = `c.id, ${whereOf("$1")} as where, ${CLIENT_OF} as "clientId", c.matter_id as "matterId"`;
    const found = await rows<Omit<NewForSpector["places"][number], "messages" | "own">>(
      q,
      at
        ? `select ${place}, 0 as of from public.channels c where c.id = $3 and c.workspace_id = $2 and c.kind not in ('dm', 'group_dm')`
        : `select ${place}, s.unread_count as of from ${WITH_NEWS} and c.kind not in ('dm', 'group_dm')
           order by s.mention_count > 0 desc, s.last_message_at desc, c.id limit ${PLACES + 1}`,
      [viewer.id, viewer.firm.id, ...(at ? [at.channel] : [])],
    );
    if (at && !found.length) return null;
    const places = found.slice(0, PLACES);
    const from = at
      ? await rows<{ id: string; of: number }>(
          q,
          `select m.id, (count(*) over ())::int as of from public.channel_messages m
           where m.channel_id = $1 and m.kind = 'message' and m.deleted_at is null and ${OWN_MESSAGES}
             and (m.created_at, m.id) >= (select x.created_at, x.id from public.channel_messages x where x.id = $2 and x.channel_id = $1)
           order by m.created_at desc, m.id desc limit ${CONVERSATION_MESSAGES}`,
          [at.channel, at.since],
        )
      : null;
    const ids = from?.map((m) => m.id) ?? (await newIn(q, viewer, places.map((p) => p.id), EACH, "latest"));
    // "Sent" in the thread of what they were asked, or in the channel after it, isn't among what's new.
    const theirs = ids.length
      ? await rows<{ id: string; channel: string }>(
          q,
          `select m.id, m.channel_id as channel from public.channel_messages m
           where m.workspace_id = $1 and m.author_id = $2 and m.kind = 'message' and m.deleted_at is null and m.channel_id = any ($3::uuid[]) and m.id <> all ($4::uuid[])
             and m.created_at > (select min(n.created_at) from public.channel_messages n where n.id = any ($4::uuid[]) and n.channel_id = m.channel_id)
             and (m.thread_parent_id is null or m.thread_parent_id in (select coalesce(n.thread_parent_id, n.id) from public.channel_messages n where n.id = any ($4::uuid[])))
           order by m.created_at desc, m.id desc limit ${OWN}`,
          [viewer.firm.id, viewer.id, places.map((p) => p.id), ids],
        )
      : [];
    const read = ids.length ? await rows<SaidRow>(q, `${SAID} where m.id = any ($1::uuid[]) order by m.created_at, m.id`, [[...ids, ...theirs.map((m) => m.id)]]) : [];
    const direct = at ? 0 : (await row<{ n: number }>(q, `select count(*)::int as n from ${WITH_NEWS} and c.kind in ('dm', 'group_dm') and $1::uuid is not null`, [viewer.id, viewer.firm.id]))!.n;
    const now = new Date();
    return {
      reader: viewer.name,
      places: places
        .map((p) => ({
          ...p,
          of: from?.[0]?.of ?? p.of,
          messages: read.filter((m) => m.channel === p.id).map((m) => said(m, now, viewer.firm.timezone)),
          own: theirs.filter((m) => m.channel === p.id).map((m) => m.id),
        })),
      direct,
      further: found.length > PLACES,
      asOf,
      firmId: viewer.firm.id,
    };
  });
  if (!news) return null;
  const { firmId, places, ...rest } = news;
  const unread = await namingDeclined(firmId, places.flatMap((p) => p.messages));
  let leftOut = 0;
  const readable = places.map((p) => {
    const its = p.messages.filter((m) => unread.has(m.id) && !p.own.includes(m.id)).length;
    leftOut += its;
    return { ...p, of: p.of - its, messages: p.messages.filter((m) => !unread.has(m.id)) };
  });
  return { ...rest, leftOut, places: readable.filter((p) => p.messages.some((m) => !p.own.includes(m.id))) };
}

export interface FoundForSpector {
  reader: string;
  /** The conversations with something found in them, the closest match first, each one's messages oldest first. */
  places: { id: string; where: string; clientId: string | null; messages: SaidMessage[] }[];
  /** Of the closest matches: those in direct messages, which aren't read. */
  direct: number;
  /** And those that weren't read since they name a client who declined AI use. */
  leftOut: number;
  /** How many messages the search finds. */
  of: number;
  asOf: string;
}

/** The most messages of a search read at once. */
const FOUND_READ = 100;

/** What a search in Messages finds for the person asking, as its page has it: the closest matches first. */
export async function foundForSpector(typed: string): Promise<FoundForSpector> {
  const { firmId, places, ...rest } = await asViewer(async (q, viewer) => {
    const asOf = await clock(q);
    const { ids, of } = await closestTo(q, viewer, typed, FOUND_READ);
    const found = ids.length ? await rows<SaidRow>(q, `${SAID} where m.id = any ($1::uuid[]) and m.deleted_at is null order by m.created_at, m.id`, [ids]) : [];
    const channels = await rows<{ id: string; where: string; clientId: string | null; direct: boolean }>(
      q,
      `select c.id, ${whereOf("$1")} as where, ${CLIENT_OF} as "clientId", c.kind in ('dm', 'group_dm') as direct from public.channels c where c.id = any ($2::uuid[])`,
      [viewer.id, [...new Set(found.map((m) => m.channel))]],
    );
    const now = new Date();
    const closest = (channel: string) => Math.min(...found.filter((m) => m.channel === channel).map((m) => ids.indexOf(m.id)));
    const isDirect = new Set(channels.filter((c) => c.direct).map((c) => c.id));
    return {
      reader: viewer.name,
      places: channels
        .filter((c) => !c.direct)
        .sort((a, b) => closest(a.id) - closest(b.id))
        .map(({ id, where, clientId }) => ({ id, where, clientId, messages: found.filter((m) => m.channel === id).map((m) => said(m, now, viewer.firm.timezone)) })),
      direct: found.filter((m) => isDirect.has(m.channel)).length,
      of,
      asOf,
      firmId: viewer.firm.id,
    };
  });
  const unread = await namingDeclined(firmId, places.flatMap((p) => p.messages));
  return { ...rest, leftOut: unread.size, places: places.map((p) => ({ ...p, messages: p.messages.filter((m) => !unread.has(m.id)) })).filter((p) => p.messages.length) };
}
