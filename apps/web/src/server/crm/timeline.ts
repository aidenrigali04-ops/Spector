import "server-only";
import type { Database } from "@specter/db";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";
import { firmMembers } from "./members";

/*
 * What happened with a client, a person or a matter, as one list, newest first, a page at a time:
 * notes, calls, meetings, finished tasks, the email threads filed from your mailbox (on a client or a
 * matter), and a matter's moves between stages (on the matter and its client). Read as the signed-in
 * person, through `public.timeline`, so the firm's rules apply.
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
}

export type CallOutcome = "connected" | "left_voicemail" | "no_answer" | "busy" | "wrong_number";

export type TimelineItem =
  | (Happened & Written & { kind: "note"; pinned: boolean })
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
    });

export type TimelineKind = TimelineItem["kind"];
export const TIMELINE_KINDS: readonly TimelineKind[] = ["note", "email", "call", "meeting", "task", "stage"];
/** What people did, as against what happened to a matter: the last of these is a record's last activity. */
export const ACTIVITY_KINDS: readonly TimelineKind[] = ["note", "email", "call", "meeting", "task"];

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

type Row = Database["public"]["Functions"]["timeline"]["Returns"][number];

interface Cursor {
  at: string;
  key: string;
}

const KEY = /^(?:(?:note|call|meeting|task|email):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|stage:\d{19})$/i;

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

function toItem(row: Row, names: ReadonlyMap<string, string>, people: ReadonlyMap<string, string>): TimelineItem {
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
  });
  switch (row.kind) {
    case "note":
      return { ...base, ...written(), kind: "note", pinned: row.pinned };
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
    default:
      return { ...base, kind: "task", by: row.by_name, title: row.title ?? "" };
  }
}

/** The firm's members by id, to name the colleagues an item mentions. */
async function memberNames(): Promise<Map<string, string>> {
  return new Map((await firmMembers()).map((m) => [m.id, m.name]));
}

/** The names of the people the rows were with, deleted ones too: what happened with them still did. */
async function personNames(rows: Row[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.flatMap((r) => (r.person_id ? [r.person_id] : [])))];
  if (!ids.length) return new Map();
  const supabase = await createSupabase();
  const { data, error } = await supabase.from("people").select("id, first_name, last_name").in("id", ids);
  if (error) throw error;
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
  const [supabase, names] = await Promise.all([createSupabase(), memberNames()]);
  const { data, error } = await supabase.rpc("timeline", {
    target_object: target.object,
    target_id: target.id,
    kinds: filter.kind ? [filter.kind] : undefined,
    by_member: filter.by,
    before_at: cursor?.at,
    before_key: cursor?.key,
    // One more than a page: if it comes back, there's an older page.
    size: TIMELINE_PAGE + 1,
  });
  if (error) throw error;
  const rows = data ?? [];
  const page = rows.slice(0, TIMELINE_PAGE);
  const last = page.at(-1);
  const people = await personNames(page);
  return {
    items: page.map((row) => toItem(row, names, people)),
    next: rows.length > TIMELINE_PAGE && last ? encodeCursor({ at: last.at, key: last.key }) : null,
  };
}

/** When something was last done on a record (a note, call, meeting, email or finished task), or null. */
export async function lastActivityAt(target: RecordRef): Promise<string | null> {
  const supabase = await createSupabase();
  const { data, error } = await supabase.rpc("timeline", { target_object: target.object, target_id: target.id, kinds: [...ACTIVITY_KINDS], size: 1 });
  if (error) throw error;
  return data?.[0]?.at ?? null;
}

/** The record's pinned note, however old, or null. */
export async function getPinned(target: RecordRef): Promise<TimelineItem | null> {
  const [supabase, names] = await Promise.all([createSupabase(), memberNames()]);
  const { data, error } = await supabase.rpc("timeline", { target_object: target.object, target_id: target.id, pinned_only: true, size: 1 });
  if (error) throw error;
  const row = data?.[0];
  return row ? toItem(row, names, await personNames([row])) : null;
}

const TABLE = { client: "clients", person: "people", matter: "matters" } as const;

/** Whether the signed-in person's firm has this record (deleted ones included): the route's 404 check. */
export async function recordExists(target: RecordRef): Promise<boolean> {
  if (!UUID.test(target.id)) return false;
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const table = TABLE[target.object];
  const { data, error } = await supabase.from(table).select("id").eq("workspace_id", viewer.firm.id).eq("id", target.id).maybeSingle();
  if (error) throw error;
  return data !== null;
}
