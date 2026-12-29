"use server";

import { mentionsIn, zonedTime, type Mentionable, type PropertyValue } from "@spector/core";
import { MEETING_TASKS_MAX } from "@spector/core/meetings";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import { logCheck } from "@/server/crm/log-notes";
import { firmMembers } from "@/server/crm/members";
import type { CallOutcome, RecordRef } from "@/server/crm/timeline";
import { viewOnlyWords } from "@/server/crm/view-only";
import { call, pgCode, rows, tryAsViewer, type DbError } from "@/server/sql";
import type { Viewer } from "@/server/viewer";

/*
 * Notes, calls and meetings, logged on a client, a person or a matter as the signed-in person (one
 * on a matter is on its client's timeline too: the database files it there). Who a note
 * @mentions is read from its text on the server, against the firm's members, so the mentions kept
 * are exactly the colleagues still named in it. The page decides what to refresh: a record reads
 * itself again, the preview its summary, and a list keeps its rows where they are.
 */

export type ActivityKind = "note" | "call" | "meeting";

export interface ActivityInput {
  kind: ActivityKind;
  target: RecordRef;
  /** The matter it's about; null for the client itself. Left out, an edit keeps it. */
  matterId?: string | null;
  /** Who the call or meeting was with; null for no one recorded. Left out, an edit keeps it. */
  personId?: string | null;
  /** When it happened; a new note left without one happened now. */
  occurredAt?: string;
  title?: string | null;
  body: string;
  direction?: "inbound" | "outbound";
  outcome?: CallOutcome | null;
  durationMinutes?: number | null;
  /**
   * An offer, a medical detail or strategy (Slice 8): it must be about a matter, stays on that matter's
   * timeline only, and keeps its mark. Left out, an edit keeps it.
   */
  marked?: "offer" | "medical" | "strategy" | null;
}

export type ActivityField = "body" | "title" | "occurredAt" | "durationMinutes";
export type ActivityResult = { ok: true; id: string } | { ok: false; message: string; field?: ActivityField };
export type Done = { ok: true } | { ok: false; message: string };

const Target = z.object({ object: z.enum(["client", "person", "matter"]), id: z.uuid() });

const Input = z.object({
  kind: z.enum(["note", "call", "meeting"]),
  target: Target,
  matterId: z.uuid().nullable().optional(),
  personId: z.uuid().nullable().optional(),
  occurredAt: z.iso.datetime({ offset: true }).optional(),
  title: z.string().trim().max(200, "Keep the title under 200 characters.").nullable().optional(),
  body: z.string().max(20_000, "Keep it under 20,000 characters."),
  direction: z.enum(["inbound", "outbound"]).optional(),
  outcome: z.enum(["connected", "left_voicemail", "no_answer", "busy", "wrong_number"]).nullable().optional(),
  durationMinutes: z.number().int("Enter whole minutes.").min(0, "Enter minutes from 0 to 1440.").max(1440, "Enter minutes from 0 to 1440.").nullable().optional(),
  marked: z.enum(["offer", "medical", "strategy"]).nullable().optional(),
});

const FIELDS = new Set<string>(["body", "title", "occurredAt", "durationMinutes"]);

/** A time this far ahead is still now: a clock a little fast shouldn't stop a log. */
const SKEW_MS = 5 * 60_000;

const NOUN: Record<ActivityKind, string> = { note: "note", call: "call", meeting: "meeting" };
const FAILED: Record<ActivityKind, string> = {
  note: "Couldn't create the note. Try again.",
  call: "Couldn't log the call. Try again.",
  meeting: "Couldn't log the meeting. Try again.",
};

type Checked = { ok: true; value: z.output<typeof Input> } | { ok: false; message: string; field?: ActivityField };

/** The input as the database takes it, or what to fix, field by field. */
function check(input: ActivityInput): Checked {
  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const field = String(issue.path[0]);
    return FIELDS.has(field) ? { ok: false, message: issue.message, field: field as ActivityField } : { ok: false, message: "That can't be saved. Check it and try again." };
  }
  const v = parsed.data;
  if (v.kind === "note" && !v.body.trim()) return { ok: false, message: "Write the note first.", field: "body" };
  if (v.kind === "meeting" && !v.title) return { ok: false, message: "Give the meeting a title.", field: "title" };
  if (v.occurredAt && Date.parse(v.occurredAt) > Date.now() + SKEW_MS) {
    return { ok: false, message: "That time hasn't come yet. Log it once it has.", field: "occurredAt" };
  }
  return { ok: true, value: v };
}

/** What a call, a meeting or a note keeps of the input: a note has no title, direction or length. */
function written(v: z.output<typeof Input>) {
  return {
    title: v.kind === "note" ? null : v.title || null,
    body: v.body.trim(),
    direction: v.kind === "call" ? (v.direction ?? "outbound") : null,
    outcome: v.kind === "call" ? (v.outcome ?? null) : null,
    duration_minutes: v.kind === "note" ? null : (v.durationMinutes ?? null),
  };
}

function refusal(error: DbError, kind: ActivityKind): string {
  const words = viewOnlyWords(error);
  if (words) return words;
  if (error.code === "23503") return "A matter, person or colleague on this was removed. Check it and try again.";
  if (error.code === "42501") return `Only the colleague who logged this ${NOUN[kind]} can change it.`;
  // A marked note's own rules (it's about a matter, stays there and keeps its mark), in the database's words.
  if (error.code === "23514" && error.message?.startsWith("A marked note")) return error.message;
  if (error.code === "23514" && error.message?.includes("activities_marked_on_matter")) return "A note marked offer, medical or strategy is about a matter. Choose one.";
  console.error("[spector] Could not save an activity", error);
  return FAILED[kind];
}

async function insertActivity(q: Queryable, viewer: Viewer, v: z.output<typeof Input>, members: readonly Mentionable[]): Promise<string> {
  const f = written(v);
  const r = await q.query<{ id: string }>(
    `insert into public.activities
       (workspace_id, kind, client_id, person_id, matter_id, occurred_at, title, body, direction, outcome, duration_minutes, mentions, marked)
     values ($1, $2::public.activity_kind, $3, $4, $5, coalesce($6::timestamptz, now()), $7, $8, $9, $10, $11, $12::uuid[], $13)
     returning id`,
    [
      viewer.firm.id,
      v.kind,
      v.target.object === "client" ? v.target.id : null,
      v.target.object === "person" ? v.target.id : (v.personId ?? null),
      v.target.object === "matter" ? v.target.id : (v.matterId ?? null),
      v.occurredAt ?? null,
      f.title,
      f.body,
      f.direction,
      f.outcome,
      f.duration_minutes,
      mentionsIn(f.body, members),
      v.marked ?? null,
    ],
  );
  return r.rows[0]!.id;
}

/** Logs a note, call or meeting on a client, a person or a matter. */
export async function logActivity(input: ActivityInput): Promise<ActivityResult> {
  const checked = check(input);
  if (!checked.ok) return checked;
  const v = checked.value;
  const members = await firmMembers();
  const { data, error } = await tryAsViewer((q, viewer) => insertActivity(q, viewer, v, members));
  if (error) return { ok: false, message: refusal(error, v.kind) };
  return { ok: true, id: data };
}

/** What a call's or a meeting's notes left to be done and changed, as the person accepted it. */
export interface LogParts {
  tasks: { title: string; /** The day it's due, on the firm's calendar. */ day: string | null; assigneeId: string; commitment: "firm" | "client" }[];
  /** `expected` is what the property held when the notes were read: it changes only while it still does. */
  changes: { object: "client" | "person" | "matter"; id: string; property: string; expected: PropertyValue; value: PropertyValue }[];
}
export type LoggedParts = ActivityResult | { ok: false; message: string; part: { kind: "task" | "change"; at: number } };

const Value = z.union([z.string().max(1000), z.number(), z.boolean(), z.array(z.string()), z.null()]);
const Parts = z.object({
  tasks: z
    .array(
      z.object({
        title: z.string().trim().min(1, "Give the task a title.").max(300, "Keep the title under 300 characters."),
        day: z.iso.date("Choose a day, or leave it empty.").nullable(),
        assigneeId: z.uuid(),
        commitment: z.enum(["firm", "client"]),
      }),
    )
    .max(MEETING_TASKS_MAX),
  changes: z.array(z.object({ object: z.enum(["client", "person", "matter"]), id: z.uuid(), property: z.string().max(60), expected: Value, value: Value })).max(60),
});

/** A task's due time when only its day is chosen, as in Meetings. */
const DUE_TIME = "09:00";
const UNSAVED = "Nothing was saved.";

/**
 * Logs a call or a meeting with the tasks and changes accepted from its notes (M1, Slice 6): all of it, or nothing, so
 * trying again never makes a task twice. What stops it is said of its own part. The changes are held to what notes may
 * change (`logCheck`), whatever is sent.
 */
export async function logWithParts(input: ActivityInput, parts: LogParts): Promise<LoggedParts> {
  const checked = check(input);
  if (!checked.ok) return checked;
  const v = checked.value;
  const given = Parts.safeParse(parts);
  if (v.kind === "note") return { ok: false, message: "That can't be saved. Check it and try again." };
  if (!given.success) {
    const { path, message } = given.error.issues[0]!;
    const [list, at, field] = path;
    if (typeof at !== "number") return { ok: false, message: "That can't be saved. Check it and try again." };
    return { ok: false, part: { kind: list === "tasks" ? "task" : "change", at }, message: field === "title" || field === "day" ? message : "This can't be saved. Untick it and try again." };
  }
  const { tasks, changes } = given.data;
  const [members, checkValue] = [await firmMembers(), await logCheck()];
  const values: PropertyValue[] = [];
  for (const [at, c] of changes.entries()) {
    const ok = checkValue(c, c.value);
    if (!ok.ok) return { ok: false, part: { kind: "change", at }, message: ok.message };
    values.push(ok.value);
  }
  const stopped: { by?: LoggedParts } = {};
  const stop = (kind: "task" | "change", at: number, message: string): never => {
    stopped.by = { ok: false, part: { kind, at }, message };
    throw new Error("A part of the log was refused");
  };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const id = await insertActivity(q, viewer, v, members);
    const matterId = v.target.object === "matter" ? v.target.id : (v.matterId ?? null);
    for (const [at, t] of tasks.entries()) {
      try {
        await q.query(
          `insert into public.tasks (workspace_id, title, due_at, assignee_id, client_id, person_id, matter_id, commitment)
           values ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [viewer.firm.id, t.title, t.day && zonedTime(t.day, DUE_TIME, viewer.firm.timezone), t.assigneeId, v.target.object === "client" ? v.target.id : null, v.target.object === "person" ? v.target.id : null, matterId, t.commitment],
        );
      } catch (err) {
        const words = viewOnlyWords(err);
        if (!words && !pgCode(err)) throw err;
        stop("task", at, words ?? (pgCode(err) === "23503" ? `Whoever has this left the firm. Choose someone else. ${UNSAVED}` : `This task couldn't be made. ${UNSAVED}`));
      }
    }
    for (const [at, c] of changes.entries()) {
      let answer: { saved: boolean; reason?: string } | null = null;
      try {
        answer = await call<{ saved: boolean; reason?: string }>(q, "public.update_property(target_object => $1, target_id => $2, property => $3, expected => $4::jsonb, value => $5::jsonb)", [c.object, c.id, c.property, JSON.stringify(c.expected), JSON.stringify(values[at] ?? null)]);
      } catch (err) {
        const words = viewOnlyWords(err);
        if (!words && !pgCode(err)) throw err;
        stop("change", at, words ?? `This couldn't be changed. Untick it to log the ${NOUN[v.kind]}. ${UNSAVED}`);
      }
      if (!answer!.saved) stop("change", at, answer!.reason === "changed" ? `Someone changed this since the notes were read. Untick it to log the ${NOUN[v.kind]}. ${UNSAVED}` : `This record was deleted, or you no longer have access to it. ${UNSAVED}`);
    }
    return id;
  });
  if (stopped.by) return stopped.by;
  if (error) return { ok: false, message: refusal(error, v.kind) };
  return { ok: true, id: data };
}

/**
 * Saves changes to a note, call or meeting its author logged. A colleague mentioned before who has
 * since left stays mentioned while their name is still in the text.
 */
export async function editActivity(id: string, input: ActivityInput): Promise<ActivityResult> {
  const checked = check(input);
  if (!checked.ok) return checked;
  if (!z.uuid().safeParse(id).success) return { ok: false, message: "That can't be saved. Check it and try again." };
  const v = checked.value;
  const members = await firmMembers();
  const { data, error } = await tryAsViewer(async (q, viewer): Promise<"gone" | "not_author" | "saved"> => {
    const current = (
      await rows<{ kind: string; mentions: string[]; created_by: string }>(
        q,
        "select kind, mentions, created_by from public.activities where id = $1 and deleted_at is null",
        [id],
      )
    )[0];
    if (!current || current.kind !== v.kind) return "gone";
    if (current.created_by !== viewer.id) return "not_author";

    const named: Mentionable[] = [...members];
    const former = current.mentions.filter((m) => !members.some((member) => member.id === m));
    if (former.length) {
      const profiles = await rows<{ id: string; name: string | null }>(
        q,
        "select id, coalesce(nullif(display_name, ''), email) as name from public.profiles where id = any($1::uuid[])",
        [former],
      );
      for (const p of profiles) named.push({ id: p.id, name: p.name ?? "" });
    }

    const f = written(v);
    const sets = ["title = $2", "body = $3", "direction = $4", "outcome = $5", "duration_minutes = $6", "mentions = $7::uuid[]"];
    const params: unknown[] = [id, f.title, f.body, f.direction, f.outcome, f.duration_minutes, mentionsIn(f.body, named)];
    const set = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (v.occurredAt) set("occurred_at", v.occurredAt);
    // What's logged on a matter stays on it.
    if (v.matterId !== undefined && v.target.object !== "matter") set("matter_id", v.matterId);
    if (v.personId !== undefined && v.target.object !== "person") set("person_id", v.personId);
    if (v.marked !== undefined) set("marked", v.marked);
    const r = await q.query(`update public.activities set ${sets.join(", ")} where id = $1 and deleted_at is null`, params);
    return r.affectedRows ? "saved" : "gone";
  });
  if (error) return { ok: false, message: refusal(error, v.kind) };
  if (data === "not_author") return { ok: false, message: `Only the colleague who logged this ${NOUN[v.kind]} can change it.` };
  if (data === "gone") return { ok: false, message: `This ${NOUN[v.kind]} was deleted, or you no longer have access to it.` };
  return { ok: true, id };
}

/** Deletes something its author logged. Undo restores it, pin and all. */
export async function deleteActivity(id: string): Promise<Done> {
  return setDeleted(id, true);
}

/** Brings back something deleted. */
export async function restoreActivity(id: string): Promise<Done> {
  return setDeleted(id, false);
}

async function setDeleted(id: string, deleted: boolean): Promise<Done> {
  if (!z.uuid().safeParse(id).success) return { ok: false, message: "That can't be found." };
  const { data, error } = await tryAsViewer(async (q) => {
    const r = await q.query(
      `update public.activities set deleted_at = ${deleted ? "now()" : "null"} where id = $1 and deleted_at is ${deleted ? "null" : "not null"}`,
      [id],
    );
    return r.affectedRows ?? 0;
  });
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    if (error.code === "42501") return { ok: false, message: `Only the colleague who logged it can ${deleted ? "delete" : "restore"} it.` };
    console.error("[spector] Could not delete or restore an activity", error);
    return { ok: false, message: deleted ? "Couldn't delete it. Try again." : "Couldn't restore it. Try again." };
  }
  if (!data) return { ok: false, message: deleted ? "It was already deleted, or you no longer have access to it." : "It was already restored." };
  return { ok: true };
}

/** Pins a note on top of a record's timeline, in place of the one pinned before. */
export async function pinNote(target: RecordRef, activityId: string): Promise<Done> {
  const parsed = Target.safeParse(target);
  if (!parsed.success || !z.uuid().safeParse(activityId).success) return { ok: false, message: "That note can't be pinned." };
  const { object, id } = parsed.data;
  const { error } = await tryAsViewer((q, viewer) =>
    q.query(
      `insert into public.record_pins (workspace_id, object, record_id, activity_id) values ($1, $2, $3, $4)
       on conflict (object, record_id) do update set workspace_id = excluded.workspace_id, activity_id = excluded.activity_id`,
      [viewer.firm.id, object, id, activityId],
    ),
  );
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    if (error.code === "23514") return { ok: false, message: `Only a note about this ${object} can be pinned here.` };
    console.error("[spector] Could not pin a note", error);
    return { ok: false, message: "Couldn't pin the note. Try again." };
  }
  return { ok: true };
}

/** Takes the pin off a record. */
export async function unpinNote(target: RecordRef): Promise<Done> {
  const parsed = Target.safeParse(target);
  if (!parsed.success) return { ok: false, message: "That note can't be unpinned." };
  const { object, id } = parsed.data;
  const { error } = await tryAsViewer((q) => q.query("delete from public.record_pins where object = $1 and record_id = $2", [object, id]));
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    console.error("[spector] Could not unpin a note", error);
    return { ok: false, message: "Couldn't unpin the note. Try again." };
  }
  return { ok: true };
}
