import "server-only";
import type { Queryable } from "@spector/db";
import { asViewer, row as oneRow, rows as allRows } from "@/server/sql";
import { firmMembers } from "./members";

/*
 * What happened with a client, a person or a matter, as one list, newest first, a page at a time:
 * notes, calls, meetings, finished tasks, the email threads filed from your mailbox (on a client or a
 * matter), a matter's moves between stages (on the matter and its client), merges (on both records),
 * and agreements once everyone has signed them (on the client, the matter and the people who signed).
 * Read as the signed-in person, through `public.timeline`, so the firm's rules apply.
 */

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A record with a timeline. */
export type RecordObject = "client" | "person" | "matter";
export interface RecordRef {
  object: RecordObject;
  id: string;
}

interface Happened {
  id: string;
  /** When it happened: a note's time, a call's, the last message in a thread, a task's completion. */
  at: string;
  matterId: string | null;
  matterNumber: string | null;
  /** The person it was about or with, when it names one. */
  personId: string | null;
  /** Their name as it reads now, so a client's timeline can say who a call was with. */
  personName: string | null;
  /** Who logged it (for an email, whose mailbox it's in); the Colleague filter matches on this. */
  byId: string | null;
}

/** A colleague @mentioned in what was written, as the firm knows them now. */
export interface Mentioned {
  id: string;
  name: string;
}

/** What a person writes: a note, or a call's or a meeting's notes. */
interface Written {
  by: string | null;
  body: string;
  /** The colleagues it @mentions who are still in the firm. */
  mentions: Mentioned[];
  /** An offer, a medical detail or strategy: it stays on its matter (Slice 8). */
  marked?: "offer" | "medical" | "strategy" | null;
}

export type CallOutcome = "connected" | "left_voicemail" | "no_answer" | "busy" | "wrong_number";

export type TimelineItem =
  | (Happened &
      Written & {
        kind: "note";
        pinned: boolean;
        /** A note's own title; notes logged on a record have none, notes added from a chat may. */
        title: string | null;
        /**
         * The chat a note was added from. `conversationId` and `title` are null when the reader can't open that
         * chat (it isn't theirs or shared with them): the timeline says only that it came from a chat.
         */
        fromChat: { conversationId: string | null; title: string | null } | null;
      })
  | (Happened &
      Written & {
        kind: "call";
        title: string | null;
        direction: "inbound" | "outbound" | null;
        outcome: CallOutcome | null;
        durationMinutes: number | null;
      })
  | (Happened & Written & { kind: "meeting"; title: string | null; durationMinutes: number | null })
  | (Happened & { kind: "email"; subject: string; messages: number; lastFrom: string; lastInbound: boolean; lastBody: string })
  | (Happened & { kind: "task"; by: string | null; title: string })
  | (Happened & {
      kind: "stage";
      by: string | null;
      /** The stage it moved to; null for a stage removed since. */
      to: string | null;
      from: string | null;
      /** The pipeline the stage is in: Intake, or a practice area's. */
      pipeline: string | null;
      matterName: string;
    })
  | (Happened & {
      kind: "merge";
      by: string | null;
      /** Whether this record was kept, or merged into the other and deleted. */
      role: "kept" | "merged";
      /** The other record, of this record's kind: the one merged in, or the one this was merged into. */
      other: { object: "client" | "person"; id: string; name: string };
      /** What moved to the kept record, by kind: matters, people, activities and so on. */
      moved: Record<string, number>;
    })
  | (Happened & {
      kind: "agreement";
      /** Who sent it. */
      by: string | null;
      title: string;
      /** Everyone who signed or approved it, in the order they did. */
      signers: string[];
      valueCents: number | null;
      currency: string;
      /** The signed copy's fingerprint. */
      hash: string | null;
    })
  | (Happened & {
      /** A meeting from Meetings (M7, slice 3), once it has started: at its start, opening its notes. */
      kind: "session";
      /** Who runs it. */
      by: string | null;
      title: string;
      endsAt: string;
      completed: boolean;
    });

export type TimelineKind = TimelineItem["kind"];
export const TIMELINE_KINDS: readonly TimelineKind[] = ["note", "email", "call", "meeting", "task", "stage", "agreement", "session"];
/** What people did, as against what happened to a matter: the last of these is a record's last activity. */
export const ACTIVITY_KINDS: readonly TimelineKind[] = ["note", "email", "call", "meeting", "task", "session"];

/** How many items a page holds. */
export const TIMELINE_PAGE = 50;

export interface TimelineFilter {
  kind?: TimelineKind;
  /** A colleague's id: only what they logged. */
  by?: string;
}

export interface TimelinePage {
  items: TimelineItem[];
  /** Where the next, older page starts; null at the first thing that happened. */
  next: string | null;
}

type Row = {
  key: string;
  kind: string;
  id: string;
  at: string;
  by_id: string | null;
  by_name: string | null;
  title: string | null;
  body: string;
  matter_id: string | null;
  matter_number: string | null;
  person_id: string | null;
  data: unknown;
  pinned: boolean;
};

/** Rows of public.timeline for a record, read as the signed-in person (the walls apply). */
async function timelineRows(
  q: Queryable,
  target: RecordRef,
  args: { kinds?: readonly string[]; by?: string; beforeAt?: string; beforeKey?: string; size: number; pinnedOnly?: boolean },
): Promise<Row[]> {
  return allRows<Row>(
    q,
    `select * from public.timeline(
       target_object => $1, target_id => $2, kinds => $3::text[], by_member => $4::uuid,
       before_at => $5::timestamptz, before_key => $6, size => $7, pinned_only => $8)`,
    [target.object, target.id, args.kinds ? [...args.kinds] : null, args.by ?? null, args.beforeAt ?? null, args.beforeKey ?? null, args.size, args.pinnedOnly ?? false],
  );
}

interface Cursor {
  at: string;
  key: string;
}

const KEY = /^(?:(?:note|call|meeting|task|email|agreement):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|stage:\d{19})$/i;

/** A page's place, opaque to the browser: where the last item it showed sits. */
export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify([cursor.at, cursor.key])).toString("base64url");
}

/** The place a cursor names, or null for anything that isn't one (a hand-edited URL). */
export function decodeCursor(value: string): Cursor | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    const [at, key] = parsed as unknown[];
    if (typeof at !== "string" || typeof key !== "string" || !KEY.test(key) || Number.isNaN(Date.parse(at))) return null;
    return { at, key };
  } catch {
    return null;
  }
}

/** Where a note added from a chat came from, by note id. */
type ChatSources = ReadonlyMap<string, { conversationId: string | null; title: string | null }>;

/** The chat each note in the rows was added from, read as the viewer: a chat they can't open stays unnamed. */
async function chatSources(q: Queryable, rows: Row[]): Promise<ChatSources> {
  const ids = rows.flatMap((r) => (r.kind === "note" ? [r.id] : []));
  if (!ids.length) return new Map();
  const data = await allRows<{ id: string; conversation_id: string | null; title: string | null }>(
    q,
    `select a.id::text as id, c.id::text as conversation_id, c.title
     from public.activities a left join public.conversations c on c.id = a.source_conversation_id
     where a.id = any($1::uuid[]) and a.source_conversation_id is not null`,
    [ids],
  );
  return new Map(
    data.map((r) => [r.id, r.conversation_id ? { conversationId: r.conversation_id, title: r.title ?? UNTITLED_CHAT } : { conversationId: null, title: null }]),
  );
}

/** What an untitled chat is called, as the chat list calls it. */
const UNTITLED_CHAT = "New chat";

function toItem(target: RecordRef, row: Row, names: ReadonlyMap<string, string>, people: ReadonlyMap<string, string>, chats: ChatSources = new Map()): TimelineItem {
  const data = (row.data ?? {}) as Record<string, unknown>;
  const base = {
    id: row.id,
    at: row.at,
    matterId: row.matter_id,
    matterNumber: row.matter_number,
    personId: row.person_id,
    personName: row.person_id ? (people.get(row.person_id) ?? null) : null,
    byId: row.by_id,
  };
  const written = () => ({
    by: row.by_name,
    body: row.body,
    mentions: ((data.mentions as string[] | undefined) ?? []).flatMap((id) => {
      const name = names.get(id);
      return name ? [{ id, name }] : [];
    }),
    marked: (data.marked as "offer" | "medical" | "strategy" | null | undefined) ?? null,
  });
  switch (row.kind) {
    case "note":
      return { ...base, ...written(), kind: "note", pinned: row.pinned, title: row.title, fromChat: chats.get(row.id) ?? null };
    case "call":
      return {
        ...base,
        ...written(),
        kind: "call",
        title: row.title,
        direction: (data.direction as "inbound" | "outbound" | null) ?? null,
        outcome: (data.outcome as CallOutcome | null) ?? null,
        durationMinutes: (data.duration_minutes as number | null) ?? null,
      };
    case "meeting":
      return { ...base, ...written(), kind: "meeting", title: row.title, durationMinutes: (data.duration_minutes as number | null) ?? null };
    case "email":
      return {
        ...base,
        kind: "email",
        subject: row.title || "(no subject)",
        messages: (data.messages as number) ?? 0,
        lastFrom: (data.last_from as string) ?? "",
        lastInbound: Boolean(data.last_inbound),
        lastBody: row.body,
      };
    case "stage":
      // Every move of a matter has the matter's id; the move's own is its key's.
      return {
        ...base,
        id: row.key.slice("stage:".length),
        kind: "stage",
        by: row.by_name,
        to: (data.to as string | null) ?? null,
        from: (data.from as string | null) ?? null,
        pipeline: (data.pipeline as string | null) ?? null,
        matterName: (data.matter_name as string | undefined) ?? "",
      };
    case "merge":
      return {
        ...base,
        kind: "merge",
        by: row.by_name,
        role: data.role === "merged" ? "merged" : "kept",
        // Only two clients or two people merge, so the other record is of the timeline's own kind.
        other: { object: target.object === "person" ? "person" : "client", id: (data.other_id as string) ?? row.id, name: (data.other_name as string | null) ?? "another record" },
        moved: (data.moved as Record<string, number> | null) ?? {},
      };
    case "agreement":
      return {
        ...base,
        kind: "agreement",
        by: row.by_name,
        title: row.title ?? "",
        signers: (data.signers as string[] | undefined) ?? [],
        valueCents: (data.value_cents as number | null) ?? null,
        currency: (data.currency as string | undefined) ?? "USD",
        hash: (data.hash as string | null) ?? null,
      };
    case "session":
      return {
        ...base,
        kind: "session",
        by: row.by_name,
        title: row.title ?? "",
        endsAt: (data.ends_at as string | undefined) ?? row.at,
        completed: data.state === "completed",
      };
    default:
      return { ...base, kind: "task", by: row.by_name, title: row.title ?? "" };
  }
}

/** The firm's members by id, to name the colleagues an item mentions. */
async function memberNames(): Promise<Map<string, string>> {
  return new Map((await firmMembers()).map((m) => [m.id, m.name]));
}

/** The names of the people the rows were with, deleted ones too: what happened with them still did. */
async function personNames(q: Queryable, rows: Row[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.flatMap((r) => (r.person_id ? [r.person_id] : [])))];
  if (!ids.length) return new Map();
  const data = await allRows<{ id: string; first_name: string; last_name: string | null }>(
    q,
    "select id, first_name, last_name from public.people where id = any($1::uuid[])",
    [ids],
  );
  return new Map(data.map((p) => [p.id, p.last_name ? `${p.first_name} ${p.last_name}` : p.first_name]));
}

/**
 * One page of a record's timeline, newest first: the first page, or the one after `before` (a
 * cursor from the page before it). A record the person can't see has an empty timeline; callers
 * check the record itself first.
 */
export async function getTimeline(target: RecordRef, filter: TimelineFilter = {}, before?: string | null): Promise<TimelinePage> {
  const cursor = before ? decodeCursor(before) : null;
  if (before && !cursor) return { items: [], next: null };
  const [names, read] = await Promise.all([
    memberNames(),
    asViewer(async (q) => {
      const rows = await timelineRows(q, target, {
        // Meetings are those logged and those held in Meetings.
        kinds: filter.kind === "meeting" ? ["meeting", "session"] : filter.kind ? [filter.kind] : undefined,
        by: filter.by,
        beforeAt: cursor?.at,
        beforeKey: cursor?.key,
        // One more than a page: if it comes back, there's an older page.
        size: TIMELINE_PAGE + 1,
      });
      const page = rows.slice(0, TIMELINE_PAGE);
      return { rows, page, people: await personNames(q, page), chats: await chatSources(q, page) };
    }),
  ]);
  const last = read.page.at(-1);
  return {
    items: read.page.map((row) => toItem(target, row, names, read.people, read.chats)),
    next: read.rows.length > TIMELINE_PAGE && last ? encodeCursor({ at: last.at, key: last.key }) : null,
  };
}

/** When something was last done on a record (a note, call, meeting, email or finished task), or null. */
export async function lastActivityAt(target: RecordRef): Promise<string | null> {
  const rows = await asViewer((q) => timelineRows(q, target, { kinds: ACTIVITY_KINDS, size: 1 }));
  return rows[0]?.at ?? null;
}

/** The record's pinned note, however old, or null. */
export async function getPinned(target: RecordRef): Promise<TimelineItem | null> {
  const [names, read] = await Promise.all([
    memberNames(),
    asViewer(async (q) => {
      const row = (await timelineRows(q, target, { pinnedOnly: true, size: 1 }))[0];
      return row ? { row, people: await personNames(q, [row]), chats: await chatSources(q, [row]) } : null;
    }),
  ]);
  return read ? toItem(target, read.row, names, read.people, read.chats) : null;
}

const TABLE = { client: "clients", person: "people", matter: "matters" } as const;

/** Whether the signed-in person's firm has this record (deleted ones included): the route's 404 check. */
export async function recordExists(target: RecordRef): Promise<boolean> {
  if (!UUID.test(target.id)) return false;
  const table = TABLE[target.object];
  const found = await asViewer((q, viewer) => oneRow(q, `select id from public.${table} where workspace_id = $1 and id = $2`, [viewer.firm.id, target.id]));
  return found !== null;
}
