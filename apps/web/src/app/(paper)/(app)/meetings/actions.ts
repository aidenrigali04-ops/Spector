"use server";

import {
  CONSENT_DECISIONS,
  CONSENT_NOTICE_VERSION,
  CONSENT_PURPOSES,
  isQuickNoteKind,
  isMeetingTemplate,
  isParticipantRole,
  lengthLabel,
  memoToFile,
  PARTICIPANT_ROLE_LABEL,
  roleOf,
  MAX_NOTE,
  NOTE_VISIBILITIES,
  parseMeetingInput,
  QUICK_NOTES,
  parseParticipantInput,
  TASK_WORDS_MAX,
  type MeetingInputField,
  type NoteVisibility,
} from "@spector/core/meetings";
import { calendarDate, timeRange } from "@spector/core";
import { bodyText, type DocJSON } from "@spector/core/docs";
import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { z } from "zod";
import { createEvent } from "@/app/(paper)/(app)/calendar/actions";
import { onlyViews, viewOnlyWords } from "@/server/crm/view-only";
import { meetingDetail } from "@/server/meetings/queries";
import { call, tryAsViewer, type DbError } from "@/server/sql";
import { getViewer } from "@/server/viewer";

/*
 * M7 Meetings, slice 1: create and change a meeting, mark it completed or canceled, and save notes. Row-level
 * security keeps changes to the organizer's own meetings, notes to their author, and links to matters the person
 * can open; a refusal comes back in the person's words.
 */

export type MeetingResult = { ok: true } | { ok: false; message: string; field?: MeetingInputField; confirmMove?: true };

const ID = z.uuid();
const FAILED = "Couldn't save the meeting. Try again.";
const NOT_YOURS = "Only the person running this meeting can change it.";

/** What a database refusal means to the person. */
function said(error: DbError, fallback = FAILED): { ok: false; message: string; field?: MeetingInputField } {
  const looks = viewOnlyWords(error);
  if (looks) return { ok: false, message: looks };
  if (error.code === "23503") return { ok: false, field: "link", message: "That matter can't be found." };
  if (error.code === "42501") return { ok: false, field: "link", message: "You can't link a client or matter you can't open." };
  if (error.code === "23514" && /before it starts/.test(error.message)) return { ok: false, message: "A meeting can't be completed before it starts." };
  if (error.code === "23514" && /matter's client/.test(error.message)) return { ok: false, field: "link", message: "Choose the matter's own client, or leave the client empty." };
  console.error("[spector] Meeting write refused", error);
  return { ok: false, message: fallback };
}

/** Starts a meeting the signed-in person runs. */
export async function createMeeting(raw: unknown): Promise<{ ok: true; id: string } | { ok: false; message: string; field?: MeetingInputField }> {
  const parsed = parseMeetingInput(raw);
  if (!parsed.ok) return parsed;
  const v = parsed.value;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query<{ id: string }>(
      `insert into public.meeting_sessions (workspace_id, title, starts_at, ends_at, time_zone, client_id, matter_id)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [viewer.firm.id, v.title, v.startsAt, v.endsAt, v.timeZone, v.clientId, v.matterId],
    );
    return r.rows[0]!.id;
  });
  if (error) return said(error);
  refresh();
  return { ok: true, id: data };
}

/**
 * Quick note (redesign R1): starts a meeting the person runs, now, for half an hour, and opens it. A phone call
 * or an in-person meeting keeps how it happens; plain notes say nothing. It's filed later, from the meeting.
 */
export async function startQuickNote(kind: unknown): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const quick = QUICK_NOTES[isQuickNoteKind(kind) ? kind : "note"];
  const start = Math.floor(Date.now() / 60_000) * 60_000;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query<{ id: string }>(
      `insert into public.meeting_sessions (workspace_id, title, starts_at, ends_at, time_zone, medium)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [viewer.firm.id, quick.title, new Date(start).toISOString(), new Date(start + 30 * 60_000).toISOString(), viewer.firm.timezone, quick.medium],
    );
    return r.rows[0]!.id;
  });
  if (error) return said(error, "Couldn't start the note. Try again.");
  refresh();
  return { ok: true, id: data };
}

/** Asked before a meeting moves to another client or matter (slice 3): its notes shared with the matter go with it. */
const MOVE_ASK = "Moving the meeting changes who can open it. Confirm the move.";

/**
 * Changes a meeting's title, time, client and matter. Moving a filed meeting to another client or matter takes a
 * fresh yes (`moveConfirmed`): the first try answers `confirmMove`, and the database checks the new matter either way.
 */
export async function updateMeeting(id: string, raw: unknown, { moveConfirmed = false }: { moveConfirmed?: boolean } = {}): Promise<MeetingResult> {
  if (!ID.safeParse(id).success) return { ok: false, message: NOT_YOURS };
  const parsed = parseMeetingInput(raw);
  if (!parsed.ok) return parsed;
  const v = parsed.value;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const [now] = (
      await q.query<{ client_id: string | null; matter_id: string | null }>(
        "select client_id, matter_id from public.meeting_sessions where id = $1 and workspace_id = $2",
        [id, viewer.firm.id],
      )
    ).rows;
    if (!now) return 0;
    const filed = now.client_id !== null || now.matter_id !== null;
    // A matter's client is filled in from the matter, so a move is a change of matter, or of client with none.
    const moves = v.matterId ? v.matterId !== now.matter_id : now.matter_id !== null || v.clientId !== now.client_id;
    if (filed && moves && !moveConfirmed) return "ask" as const;
    const r = await q.query(
      `update public.meeting_sessions set title = $3, starts_at = $4, ends_at = $5, time_zone = $6, client_id = $7, matter_id = $8
       where id = $1 and workspace_id = $2`,
      [id, viewer.firm.id, v.title, v.startsAt, v.endsAt, v.timeZone, v.clientId, v.matterId],
    );
    return r.affectedRows ?? 0;
  });
  if (error) return said(error);
  if (data === "ask") return { ok: false, message: MOVE_ASK, confirmMove: true };
  if (!data) return { ok: false, message: NOT_YOURS };
  refresh();
  return { ok: true };
}

const NO_EVENT = "That event can't be found, or you can't open it.";
/** Opening an event's meeting makes it the first time, which takes somebody who works on the matter. */
const NO_MEETING_YET = "There's no meeting page for this event yet. Ask someone who works on the matter to open it first.";

/**
 * The meeting for one time of a calendar event, found or made (slice 3): the same meeting from the calendar, the
 * matter and Meetings. Only someone who can open the event gets it. `occurrence` is a repeating event's time, its key.
 */
export async function openMeetingForEvent(eventId: string, occurrence: unknown): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  if (!ID.safeParse(eventId).success) return { ok: false, message: NO_EVENT };
  const at = typeof occurrence === "string" && occurrence.length <= 40 ? occurrence : null;
  const { data, error } = await tryAsViewer(async (q) => (await q.query<{ id: string }>("select public.meeting_for_event($1, $2) as id", [eventId, at])).rows[0]!.id);
  if (error) {
    if (error.code === "P0002") return { ok: false, message: NO_EVENT };
    if (error.code === "23514") return { ok: false, message: error.message };
    if (onlyViews(error)) return { ok: false, message: NO_MEETING_YET };
    console.error("[spector] Couldn't open an event's meeting", error);
    return { ok: false, message: "Couldn't open the meeting. Try again." };
  }
  return { ok: true, id: data };
}

const STATE = z.enum(["scheduled", "completed", "canceled"]);

/** Marks a meeting completed, canceled, or back to scheduled. Only a person does this; time passing never does. */
export async function setMeetingState(id: string, state: unknown): Promise<MeetingResult> {
  const s = STATE.safeParse(state);
  if (!ID.safeParse(id).success || !s.success) return { ok: false, message: NOT_YOURS };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query("update public.meeting_sessions set state = $3 where id = $1 and workspace_id = $2", [id, viewer.firm.id, s.data]);
    return r.affectedRows ?? 0;
  });
  if (error) return said(error);
  if (!data) return { ok: false, message: NOT_YOURS };
  refresh();
  return { ok: true };
}

export type NoteResult = { ok: true; id: string; revision: number; updatedAt: string } | { ok: false; message: string };

const NOTE = z.object({
  meetingId: z.uuid(),
  /** The note being saved again; none writes a new one. */
  noteId: z.uuid().nullable(),
  body: z.string().max(MAX_NOTE),
  visibility: z.enum(NOTE_VISIBILITIES as unknown as [NoteVisibility, ...NoteVisibility[]]),
  /** The note as the editor holds it (R2); body is its text. None keeps a note written before the notepad as text. */
  doc: z.object({ type: z.literal("doc") }).loose().nullable().optional(),
});
/** The most a note's document may weigh, as the database checks it. */
const MAX_NOTE_DOC = 1_000_000;
const NOTE_FAILED = "Couldn't save your notes. Try again.";
/** Somebody who can only look at the matter keeps notes for themself. */
const ONLY_YOUR_NOTES = "You can view this matter, not change it. Your own notes on this meeting stay private.";

/**
 * Saves the person's notes on a meeting. The first save writes the note; each later one changes that same note,
 * and the database keeps every version. The page doesn't refresh: the editor already shows what was saved.
 */
export async function saveNote(raw: unknown): Promise<NoteResult> {
  const n = NOTE.safeParse(raw);
  if (!n.success) return { ok: false, message: n.error.issues.some((i) => i.code === "too_big") ? "These notes are too long to save." : NOTE_FAILED };
  const { meetingId, noteId, body, visibility } = n.data;
  const doc = n.data.doc ? JSON.stringify(n.data.doc) : null;
  if (doc && doc.length > MAX_NOTE_DOC) return { ok: false, message: "These notes are too long to save." };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const returning = `returning id, revision, to_json(updated_at) #>> '{}' as "updatedAt"`;
    const r = noteId
      ? await q.query<{ id: string; revision: number; updatedAt: string }>(
          `update public.meeting_notes set body = $3, visibility = $4, doc = coalesce($5::jsonb, doc) where id = $1 and session_id = $2 ${returning}`,
          [noteId, meetingId, body, visibility, doc],
        )
      : await q.query<{ id: string; revision: number; updatedAt: string }>(
          `insert into public.meeting_notes (session_id, workspace_id, body, visibility, doc) values ($1, $2, $3, $4, $5::jsonb) ${returning}`,
          [meetingId, viewer.firm.id, body, visibility, doc],
        );
    if (r.rows[0]) return r.rows[0];
    // An unchanged save changes nothing: read the note back as it is.
    if (noteId) {
      const same = await q.query<{ id: string; revision: number; updatedAt: string }>(
        `select id, revision, to_json(updated_at) #>> '{}' as "updatedAt" from public.meeting_notes where id = $1 and author_id = $2`,
        [noteId, viewer.id],
      );
      return same.rows[0] ?? null;
    }
    return null;
  });
  if (error) {
    if (onlyViews(error)) return { ok: false, message: ONLY_YOUR_NOTES };
    if (error.code === "42501" || error.code === "23503") return { ok: false, message: "This meeting can't be found." };
    console.error("[spector] Note save refused", error);
    return { ok: false, message: NOTE_FAILED };
  }
  if (!data) return { ok: false, message: "Only the person who wrote these notes can change them." };
  return { ok: true, ...data };
}

// ───────────────────────────── slice 2: people and consent ─────────────────────────────

export type PeopleResult = { ok: true } | { ok: false; message: string };

const NOT_RUNNING = "Only the person running this meeting can change who is in it.";

/** Adds a firm member or a guest. Someone added once the meeting has started is a late joiner: not invited. */
export async function addParticipant(meetingId: string, raw: unknown): Promise<PeopleResult> {
  if (!ID.safeParse(meetingId).success) return { ok: false, message: NOT_RUNNING };
  const parsed = parseParticipantInput(raw);
  if (!parsed.ok) return parsed;
  const v = parsed.value;
  const { error } = await tryAsViewer(async (q, viewer) => {
    if (v.kind === "member") {
      await q.query("insert into public.meeting_participants (session_id, workspace_id, user_id, invited) values ($1, $2, $3, $4)", [meetingId, viewer.firm.id, v.userId, v.invited]);
    } else {
      await q.query("insert into public.meeting_participants (session_id, workspace_id, guest_name, guest_email, invited) values ($1, $2, $3, $4, $5)", [
        meetingId,
        viewer.firm.id,
        v.name,
        v.email,
        v.invited,
      ]);
    }
  });
  if (error) {
    if (error.code === "23505") return { ok: false, message: "They're already in this meeting." };
    if (error.code === "23514" && /can open/.test(error.message)) return { ok: false, message: "They can't open this meeting's client or matter, so they can't be added." };
    if (error.code === "23503") return { ok: false, message: "They aren't a member of the firm." };
    if (error.code === "42501") return { ok: false, message: viewOnlyWords(error) ?? NOT_RUNNING };
    console.error("[spector] Couldn't add a participant", error);
    return { ok: false, message: "Couldn't add them. Try again." };
  }
  refresh();
  return { ok: true };
}

/** Takes off someone added by mistake. Once any consent is recorded for them, they stay, and so does the record. */
export async function removeParticipant(participantId: string): Promise<PeopleResult> {
  if (!ID.safeParse(participantId).success) return { ok: false, message: NOT_RUNNING };
  const { data, error } = await tryAsViewer(async (q) => (await q.query("delete from public.meeting_participants where id = $1", [participantId])).affectedRows ?? 0);
  if (error) {
    if (error.code === "23503") return { ok: false, message: "Their consent is on record, so they stay in the meeting." };
    const looks = viewOnlyWords(error);
    if (looks) return { ok: false, message: looks };
    console.error("[spector] Couldn't remove a participant", error);
    return { ok: false, message: "Couldn't remove them. Try again." };
  }
  if (!data) return { ok: false, message: NOT_RUNNING };
  refresh();
  return { ok: true };
}

const ATTENDANCE_VALUE = z.enum(["unknown", "attended", "absent"]);

/** Marks whether someone attended. The organizer marks anyone; a member marks only themself. */
export async function setAttendance(participantId: string, attendance: unknown): Promise<PeopleResult> {
  const a = ATTENDANCE_VALUE.safeParse(attendance);
  if (!ID.safeParse(participantId).success || !a.success) return { ok: false, message: NOT_RUNNING };
  const { data, error } = await tryAsViewer(
    async (q) => (await q.query("update public.meeting_participants set attendance = $2 where id = $1", [participantId, a.data])).affectedRows ?? 0,
  );
  if (error) {
    if (error.code === "42501") return { ok: false, message: "You can mark only your own attendance." };
    console.error("[spector] Couldn't mark attendance", error);
    return { ok: false, message: "Couldn't mark attendance. Try again." };
  }
  if (!data) return { ok: false, message: "You can mark only your own attendance." };
  refresh();
  return { ok: true };
}

const CONSENT = z.object({
  participantId: z.uuid(),
  purpose: z.enum(CONSENT_PURPOSES),
  decision: z.enum(CONSENT_DECISIONS),
  /** When the person decided; none is now. */
  decidedAt: z.iso.datetime({ offset: true }).nullable(),
});

/**
 * Records a person's decision for one purpose, as a new record: the notice they were shown is today's version.
 * The organizer records anyone's; a member records their own. Nothing here touches a meeting app.
 */
export async function recordConsent(raw: unknown): Promise<PeopleResult> {
  const c = CONSENT.safeParse(raw);
  if (!c.success) return { ok: false, message: "Choose what they decided." };
  const { participantId, purpose, decision, decidedAt } = c.data;
  const { error } = await tryAsViewer(async (q, viewer) => {
    await q.query(
      `insert into public.meeting_consents (participant_id, workspace_id, purpose, decision, decided_at, notice_version)
       values ($1, $2, $3, $4, coalesce($5::timestamptz, now()), $6)`,
      [participantId, viewer.firm.id, purpose, decision, decidedAt, CONSENT_NOTICE_VERSION],
    );
  });
  if (error) {
    if (error.code === "23514" && /withdrawn/.test(error.message)) return { ok: false, message: "Only consent that was given can be withdrawn." };
    if (error.code === "23514" && /after the last/.test(error.message)) return { ok: false, message: "That time is before their last decision. Use a later time." };
    if (error.code === "23514" && /future/.test(error.message)) return { ok: false, message: "A decision can't be in the future." };
    if (error.code === "42501") return { ok: false, message: "Only the person running this meeting, or the person themself, can record consent." };
    console.error("[spector] Couldn't record consent", error);
    return { ok: false, message: "Couldn't record that. Try again." };
  }
  refresh();
  return { ok: true };
}

/** A task as a meeting's action items list it (slice 4). */
export interface ActionItem {
  id: string;
  title: string;
  owner: string;
  dueAt: string | null;
  done: boolean;
  /** Whose it is to do: the firm's, or a promise the client made. */
  commitment: "firm" | "client";
}

export type ActionItemResult =
  | { ok: true; id: string }
  | { ok: false; message: string; field?: "title" | "dueAt"; existing?: ActionItem; similar?: ActionItem };

const ActionInput = z.object({
  meetingId: z.uuid(),
  noteId: z.uuid().nullable(),
  text: z.string().trim().min(1, "Select the words the task comes from.").max(TASK_WORDS_MAX, "Select fewer words: a line or two."),
  title: z.string().trim().min(1, "Give the task a title.").max(300, "Keep the title under 300 characters."),
  assigneeId: z.uuid(),
  dueAt: z.iso.datetime({ offset: true }),
  commitment: z.enum(["firm", "client"]),
  /** Link this existing task to the words instead of making one. */
  linkTo: z.uuid().optional(),
  /** Make a new task even though one like it is on the matter. */
  anyway: z.boolean().optional(),
});

const ACTION_ITEM = `t.id, t.title, coalesce(nullif(p.display_name, ''), p.email, 'Former member') as owner, t.due_at as "dueAt",
  t.completed_at is not null as done, t.commitment`;

/**
 * Turns words from a meeting's notes into a task with an owner and a due date, on the meeting's client and matter and
 * so on the owner's calendar (slice 4). The same words of the same meeting give back the task already made; a task
 * like it already on the matter is offered to link instead; and an existing task can be linked to the words.
 */
export async function makeTaskFromNote(raw: unknown): Promise<ActionItemResult> {
  const parsed = ActionInput.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const field = String(issue.path[0]);
    return field === "title" || field === "dueAt" ? { ok: false, field, message: field === "dueAt" ? "Choose when it's due." : issue.message } : { ok: false, message: issue.message };
  }
  const v = parsed.data;
  const { data, error } = await tryAsViewer(async (q, viewer): Promise<ActionItemResult> => {
    const [meeting] = (
      await q.query<{ client_id: string | null; matter_id: string | null }>("select client_id, matter_id from public.meeting_sessions where id = $1 and workspace_id = $2", [
        v.meetingId,
        viewer.firm.id,
      ])
    ).rows;
    if (!meeting) return { ok: false, message: "That meeting can't be found." };
    const item = async (where: string, params: unknown[]) =>
      (await q.query<ActionItem>(`select ${ACTION_ITEM} from public.tasks t left join public.profiles p on p.id = t.assignee_id where ${where} limit 1`, params)).rows[0];

    if (v.linkTo) {
      const linked = await q.query(
        `update public.tasks set meeting_id = $3, meeting_note_id = $4, from_text = $5
         where id = $1 and workspace_id = $2 and meeting_id is null and deleted_at is null`,
        [v.linkTo, viewer.firm.id, v.meetingId, v.noteId, v.text],
      );
      return linked.affectedRows ? { ok: true, id: v.linkTo } : { ok: false, message: "That task is already linked to a meeting, or was deleted." };
    }
    const same = await item("t.meeting_id = $1 and t.source_key = private.meeting_line_key($2) and t.deleted_at is null", [v.meetingId, v.text]);
    if (same) return { ok: false, message: "These words are already a task.", existing: same };
    if (!v.anyway && (meeting.matter_id || meeting.client_id)) {
      const like = await item(
        `t.workspace_id = $1 and t.deleted_at is null and t.completed_at is null and t.meeting_id is null
         and (case when $2::uuid is not null then t.matter_id = $2::uuid else t.client_id = $3::uuid and t.matter_id is null end)
         and lower(btrim(t.title)) = lower(btrim($4))`,
        [viewer.firm.id, meeting.matter_id, meeting.client_id, v.title],
      );
      if (like) return { ok: false, message: "A task like this is already on the matter.", similar: like };
    }
    const made = await q.query<{ id: string }>(
      `insert into public.tasks (workspace_id, title, due_at, assignee_id, client_id, matter_id, meeting_id, meeting_note_id, from_text, commitment)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       on conflict (meeting_id, source_key) where meeting_id is not null and deleted_at is null do nothing
       returning id`,
      [viewer.firm.id, v.title, v.dueAt, v.assigneeId, meeting.client_id, meeting.matter_id, v.meetingId, v.noteId, v.text, v.commitment],
    );
    if (made.rows[0]) return { ok: true, id: made.rows[0].id };
    // Someone made it a moment ago.
    const raced = await item("t.meeting_id = $1 and t.source_key = private.meeting_line_key($2) and t.deleted_at is null", [v.meetingId, v.text]);
    return raced ? { ok: false, message: "These words are already a task.", existing: raced } : { ok: false, message: "Couldn't make the task. Try again." };
  });
  if (error) {
    if (error.code === "23503") return { ok: false, message: "The owner, the meeting or the note was removed. Check it and try again." };
    if (error.code === "42501") return { ok: false, message: viewOnlyWords(error) ?? "You can't add a task to this meeting's matter." };
    if (error.code === "23505") return { ok: false, message: "These words are already a task." };
    if (error.code === "23514") return { ok: false, message: "That task is on another matter. Link a task on the meeting's matter, or make a new one." };
    console.error("[spector] Couldn't make a task from a note", error);
    return { ok: false, message: "Couldn't make the task. Try again." };
  }
  if (data.ok) refresh();
  return data;
}

// ───────────────────────────── redesign R2: the notepad ─────────────────────────────

/** Sets the template a meeting's notes follow, or clears it. Only its organizer does; the database checks. */
export async function setMeetingTemplate(id: string, template: unknown): Promise<MeetingResult> {
  if (!ID.safeParse(id).success || (template !== null && !isMeetingTemplate(template))) return { ok: false, message: FAILED };
  const { data, error } = await tryAsViewer(
    async (q) => (await q.query("update public.meeting_sessions set template = $2 where id = $1", [id, template])).affectedRows ?? 0,
  );
  if (error) return said(error);
  if (!data) return { ok: false, message: NOT_YOURS };
  refresh();
  return { ok: true };
}

/** Says who someone is in a meeting: the firm, the client, opposing counsel or someone else. Only its organizer does. */
export async function setParticipantRole(participantId: string, role: unknown): Promise<PeopleResult> {
  if (!ID.safeParse(participantId).success || (role !== null && !isParticipantRole(role))) return { ok: false, message: FAILED };
  const { data, error } = await tryAsViewer(
    async (q) => (await q.query("update public.meeting_participants set role = $2 where id = $1", [participantId, role])).affectedRows ?? 0,
  );
  if (error) {
    if (error.code === "42501") return { ok: false, message: viewOnlyWords(error) ?? NOT_YOURS };
    console.error("[spector] Role change refused", error);
    return { ok: false, message: FAILED };
  }
  if (!data) return { ok: false, message: NOT_YOURS };
  refresh();
  return { ok: true };
}

// ───────────────────────────── Redesign R3: the right panel ─────────────────────────────

/**
 * Files a meeting under a matter, from the panel's File it or Change; the matter brings its client. Moving a meeting
 * that's already filed waits on the same question as Edit, since it changes who can open it.
 */
export async function fileMeeting(
  id: string,
  matterId: string,
  { moveConfirmed = false }: { moveConfirmed?: boolean } = {},
): Promise<MeetingResult> {
  if (!ID.safeParse(id).success || !ID.safeParse(matterId).success)
    return { ok: false, message: NOT_YOURS };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const [now] = (
      await q.query<{ client_id: string | null; matter_id: string | null }>(
        "select client_id, matter_id from public.meeting_sessions where id = $1 and workspace_id = $2",
        [id, viewer.firm.id],
      )
    ).rows;
    if (!now) return 0;
    if (now.matter_id === matterId) return 1;
    if ((now.client_id !== null || now.matter_id !== null) && !moveConfirmed) return "ask" as const;
    const r = await q.query(
      "update public.meeting_sessions set matter_id = $3, client_id = null where id = $1 and workspace_id = $2",
      [id, viewer.firm.id, matterId],
    );
    return r.affectedRows ?? 0;
  });
  if (error) return said(error);
  if (data === "ask") return { ok: false, message: MOVE_ASK, confirmMove: true };
  if (!data) return { ok: false, message: NOT_YOURS };
  refresh();
  return { ok: true };
}

const NO_MEETING = "That meeting can't be found, or you can't open it.";
const MEMO_FAILED = "Couldn't make the memo. Try again.";

/**
 * The meeting as a memo to file in Docs, filed with the meeting's client and matter, as the signed-in person: one
 * transaction makes the document and saves the memo as its first revision, as Docs' Word upload does. The person's
 * shared notes and colleagues' go in; private notes never do. The database decides who may file a document where.
 */
export async function openMemoInDocs(
  id: string,
): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  if (!ID.safeParse(id).success) return { ok: false, message: NO_MEETING };
  const m = await meetingDetail(id);
  if (!m) return { ok: false, message: NO_MEETING };
  const client = m.client;
  if (!client)
    return { ok: false, message: "File the meeting first: a memo is kept with its client." };
  const tz = m.timeZone;
  const shared = m.notes.filter((n) => n.visibility === "matter");
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const own = shared.find((n) => n.author.id === viewer.id);
    const memo = memoToFile({
      title: m.title,
      when: [
        calendarDate(new Date(m.startsAt), tz),
        timeRange(m.startsAt, m.endsAt, tz),
        m.how,
        lengthLabel(m.startsAt, m.endsAt),
      ]
        .filter(Boolean)
        .join(" · "),
      filed: m.matter?.name ?? client.name,
      author: viewer.name,
      people: m.participants.map((p) => {
        const role = roleOf(p);
        return role ? `${p.name} (${PARTICIPANT_ROLE_LABEL[role]})` : p.name;
      }),
      notes: own ? { doc: own.doc, body: own.body } : null,
      team: shared
        .filter((n) => n.author.id !== viewer.id)
        .map((n) => ({ by: n.author.name, doc: n.doc, body: n.body })),
      tasks: m.tasks.map((t) => ({
        title: t.title,
        detail: [
          t.owner,
          t.dueAt ? `due ${calendarDate(new Date(t.dueAt), tz)}` : null,
          t.done ? "done" : null,
        ]
          .filter(Boolean)
          .join(", "),
      })),
    });
    const doc = await call<string>(
      q,
      "public.document_create(ws => $1, client => $2, matter => $3, title => $4, template => null)",
      [viewer.firm.id, client.id, m.matter?.id ?? null, memo.title],
    );
    await call<number>(
      q,
      "public.document_save(doc => $1, expected_revision => 0, content => $2::jsonb, body_text => $3, attempt => $4)",
      [doc, JSON.stringify(memo.content), bodyText(memo.content as DocJSON), randomUUID()],
    );
    return doc;
  });
  if (error) {
    if (["P0002", "42501"].includes(error.code ?? ""))
      return { ok: false, message: viewOnlyWords(error) ?? "You can't make a document for this client or matter." };
    console.error("[spector] Couldn't make a memo from a meeting", error);
    return { ok: false, message: MEMO_FAILED };
  }
  return { ok: true, id: data };
}

/**
 * The follow-up, from the panel: an event on Calendar, made by Calendar's own action so its rules hold (the firm's
 * people are invited, behind the matter's wall), and its meeting with the same people, guests from outside the firm
 * and their roles included. Somebody of the firm who can't open what it's for any more, as when their cover of the matter
 * has ended, is left out, and `left` names them. If the people can't be copied, the event still stands, and the answer
 * says so.
 */
export async function scheduleFollowUp(
  id: string,
  raw: unknown,
): Promise<
  { ok: true; id: string | null; left: string[] } | { ok: false; message: string; field?: MeetingInputField }
> {
  if (!ID.safeParse(id).success) return { ok: false, message: NO_MEETING };
  const parsed = parseMeetingInput(raw);
  if (!parsed.ok) return parsed;
  const v = parsed.value;
  const m = await meetingDetail(id);
  if (!m) return { ok: false, message: NO_MEETING };
  const viewer = await getViewer();
  const members = m.participants.flatMap((p) =>
    p.userId && p.userId !== viewer.id ? [p.userId] : [],
  );
  const able = await tryAsViewer(async (q, viewer) => {
    const r = await q.query<{ id: string }>(
      "select u.id from unnest($1::uuid[]) as u (id) where private.linked_visible_to(u.id, $2, $3, $4)",
      [members, viewer.firm.id, v.matterId ? null : v.clientId, v.matterId],
    );
    return new Set(r.rows.map((x) => x.id));
  });
  if (able.error) return said(able.error, "Couldn't schedule the follow-up. Try again.");
  const people = m.participants.filter((p) => !p.userId || p.userId === viewer.id || able.data.has(p.userId));
  const left = m.participants.filter((p) => !people.includes(p)).map((p) => p.name);
  const made = await createEvent({
    kind: "meeting",
    title: v.title,
    allDay: false,
    startsAt: v.startsAt,
    endsAt: v.endsAt,
    timeZone: v.timeZone,
    matterId: v.matterId,
    clientId: v.matterId ? null : v.clientId,
    description: `Follows up on ${m.title}, ${calendarDate(new Date(m.startsAt), m.timeZone)}.`,
    guestIds: members.filter((id) => able.data.has(id)),
  });
  if (!made.ok) {
    const field =
      made.field === "title" || made.field === "when"
        ? made.field
        : made.field === "matterId" || made.field === "clientId"
          ? "link"
          : undefined;
    return { ok: false, message: made.message, field };
  }
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const session = await call<string>(q, "public.meeting_for_event(e => $1, at => null)", [
      made.id,
    ]);
    // A phone call's follow-up is a phone call, until someone says otherwise.
    if (m.medium) await q.query("update public.meeting_sessions set medium = $2 where id = $1", [session, m.medium]);
    for (const p of people) {
      await q.query(
        `insert into public.meeting_participants (session_id, workspace_id, user_id, guest_name, guest_email, role)
         values ($1, $2, $3, $4, $5, $6) on conflict do nothing`,
        [
          session,
          viewer.firm.id,
          p.userId,
          p.userId ? null : p.name,
          p.userId ? null : p.email,
          p.role,
        ],
      );
    }
    return session;
  });
  if (error) {
    console.error("[spector] The follow-up's meeting couldn't take its people", error);
    return { ok: true, id: null, left };
  }
  refresh();
  return { ok: true, id: data, left };
}

// ───────────────────────────── Redesign R4: the client's portal ─────────────────────────────

const ShareInput = z.object({
  /** Null to leave each as it is: someone else may have changed it since the page was opened. */
  title: z.string().trim().min(1, "Give it a name for the client.").max(200, "Keep the name under 200 characters.").nullable(),
  withPlace: z.boolean().nullable(),
  recap: z.string().trim().max(5000, "Keep the recap under 5,000 characters."),
  /** An attorney reads the recap before the client does. */
  hold: z.boolean(),
  /** Where the person saw it filed: it's shared with that client and no other. */
  clientId: z.uuid(),
  matterId: z.uuid().nullable(),
  /** One recap, however many times it's sent: a reply can be lost after the recap went through. */
  attempt: z.uuid(),
});

export type ShareResult = { ok: true } | { ok: false; message: string; field?: "title" | "recap" };

const SHARE_FAILED = "Couldn't share the meeting. Try again.";
const MOVED = "spector: the meeting was filed somewhere else";
const ENDED = "spector: the meeting was taken out of the portal";
const OTHER_WORDS = "spector: this recap went through with other words";

/**
 * Shows a meeting to its client in their portal, under a name written for them, or changes how it shows; with a recap,
 * when there is one, as an update to that client, so it's reviewed, read and kept as any update is. All of it or none.
 */
export async function shareMeeting(id: string, raw: unknown): Promise<ShareResult> {
  if (!ID.safeParse(id).success) return { ok: false, message: NO_MEETING };
  const parsed = ShareInput.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const field = issue.path[0];
    return field === "title" || field === "recap" ? { ok: false, message: issue.message, field } : { ok: false, message: SHARE_FAILED };
  }
  const v = parsed.data;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const kept = await q.query(
      `update public.meeting_shares set title = coalesce($2, title), with_place = coalesce($3, with_place) where meeting_id = $1 and ended_at is null`,
      [id, v.title, v.withPlace],
    );
    if (!kept.affectedRows) {
      if (v.title === null) throw new Error(ENDED);
      await q.query(
        `insert into public.meeting_shares (workspace_id, meeting_id, title, with_place) values ($1, $2, $3, coalesce($4, true))
         on conflict (meeting_id) where ended_at is null do update set title = excluded.title, with_place = excluded.with_place`,
        [viewer.firm.id, id, v.title, v.withPlace],
      );
    }
    // It can't be filed anywhere else from here until this is done (check_meeting_share).
    const [now] = (await q.query<{ client_id: string | null; matter_id: string | null }>("select client_id, matter_id from public.meeting_sessions where id = $1", [id])).rows;
    if (now?.client_id !== v.clientId || now.matter_id !== v.matterId) throw new Error(MOVED);
    if (v.recap) {
      const update = await q.query<{ id: string }>(
        `insert into public.client_updates (id, workspace_id, client_id, matter_id, channel, body, status) values ($1, $2, $3, $4, 'portal', $5, $6)
         on conflict (id) do nothing returning id`,
        [v.attempt, viewer.firm.id, v.clientId, v.matterId, v.recap, v.hold ? "held" : "sent"],
      );
      if (update.rows.length) await q.query("insert into public.meeting_recaps (update_id, workspace_id, meeting_id) values ($1, $2, $3)", [v.attempt, viewer.firm.id, id]);
      else if ((await q.query("select 1 from public.client_updates where id = $1 and body = $2", [v.attempt, v.recap])).rows.length === 0) throw new Error(OTHER_WORDS);
    }
    return true;
  });
  if (error) {
    if (error.message === MOVED) return { ok: false, message: "The meeting was filed somewhere else since you opened this. Reload the page, and check who would see it." };
    if (error.message === ENDED) return { ok: false, message: "Someone took it out of the portal since you opened this. Reload the page to share it again." };
    if (error.message === OTHER_WORDS) return { ok: false, message: "This recap already went through, as it was before you changed it. Reload the page to see it, and write another if it needs more." };
    if (error.code === "23514" && error.message.startsWith("File the meeting")) return { ok: false, message: error.message };
    if (["42501", "23503"].includes(error.code ?? "")) return { ok: false, message: viewOnlyWords(error) ?? "You can't share this meeting with its client." };
    console.error("[spector] Couldn't share a meeting", error);
    return { ok: false, message: SHARE_FAILED };
  }
  if (!data) return { ok: false, message: SHARE_FAILED };
  refresh();
  return { ok: true };
}

/** Takes a meeting out of the client's portal. A recap they were sent stays with their updates there. */
export async function unshareMeeting(id: string): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!ID.safeParse(id).success) return { ok: false, message: NO_MEETING };
  const { data, error } = await tryAsViewer(
    async (q) => (await q.query("update public.meeting_shares set ended_at = now() where meeting_id = $1 and ended_at is null", [id])).affectedRows ?? 0,
  );
  if (error) {
    const looks = viewOnlyWords(error);
    if (looks) return { ok: false, message: looks };
    console.error("[spector] Couldn't take a meeting out of the portal", error);
    return { ok: false, message: "Couldn't take it out of the portal. Try again." };
  }
  refresh();
  return data ? { ok: true } : { ok: false, message: "It isn't in the portal any more." };
}

/** Sends a recap an attorney was asked to read first. The database lets only an attorney, an admin or an owner. */
export async function sendHeldRecap(updateId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const gone = "This was deleted, or you no longer have access to it.";
  if (!ID.safeParse(updateId).success) return { ok: false, message: gone };
  const { data, error } = await tryAsViewer(
    async (q) =>
      (
        await q.query(
          `update public.client_updates u set status = 'sent'
            where u.id = $1 and u.deleted_at is null and exists (select 1 from public.meeting_recaps r where r.update_id = u.id)`,
          [updateId],
        )
      ).affectedRows ?? 0,
  );
  if (error) {
    if (error.code === "42501") return { ok: false, message: viewOnlyWords(error) ?? (/attorney/i.test(error.message) ? error.message : gone) };
    // The triggers' own refusals are written for people ("A sent update can't be changed.").
    if (error.code === "23514" && /^[A-Z].*\.$/.test(error.message)) return { ok: false, message: error.message };
    console.error("[spector] Couldn't send a held recap", error);
    return { ok: false, message: "Couldn't send the recap. Try again." };
  }
  if (!data) return { ok: false, message: gone };
  refresh();
  return { ok: true };
}
