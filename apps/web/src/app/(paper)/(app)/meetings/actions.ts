"use server";

import { MAX_NOTE, NOTE_VISIBILITIES, parseMeetingInput, type MeetingInputField, type NoteVisibility } from "@spector/core/meetings";
import { refresh } from "next/cache";
import { z } from "zod";
import { tryAsViewer, type DbError } from "@/server/sql";

/*
 * M7 Meetings, slice 1: create and change a meeting, mark it completed or canceled, and save notes. Row-level
 * security keeps changes to the organizer's own meetings, notes to their author, and links to matters the person
 * can open; a refusal comes back in the person's words.
 */

export type MeetingResult = { ok: true } | { ok: false; message: string; field?: MeetingInputField };

const ID = z.uuid();
const FAILED = "Couldn't save the meeting. Try again.";
const NOT_YOURS = "Only the person running this meeting can change it.";

/** What a database refusal means to the person. */
function said(error: DbError, fallback = FAILED): { ok: false; message: string; field?: MeetingInputField } {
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

/** Changes a meeting's title, time, client and matter. */
export async function updateMeeting(id: string, raw: unknown): Promise<MeetingResult> {
  if (!ID.safeParse(id).success) return { ok: false, message: NOT_YOURS };
  const parsed = parseMeetingInput(raw);
  if (!parsed.ok) return parsed;
  const v = parsed.value;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query(
      `update public.meeting_sessions set title = $3, starts_at = $4, ends_at = $5, time_zone = $6, client_id = $7, matter_id = $8
       where id = $1 and workspace_id = $2`,
      [id, viewer.firm.id, v.title, v.startsAt, v.endsAt, v.timeZone, v.clientId, v.matterId],
    );
    return r.affectedRows ?? 0;
  });
  if (error) return said(error);
  if (!data) return { ok: false, message: NOT_YOURS };
  refresh();
  return { ok: true };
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
});
const NOTE_FAILED = "Couldn't save your notes. Try again.";

/**
 * Saves the person's notes on a meeting. The first save writes the note; each later one changes that same note,
 * and the database keeps every version. The page doesn't refresh: the editor already shows what was saved.
 */
export async function saveNote(raw: unknown): Promise<NoteResult> {
  const n = NOTE.safeParse(raw);
  if (!n.success) return { ok: false, message: n.error.issues.some((i) => i.code === "too_big") ? "These notes are too long to save." : NOTE_FAILED };
  const { meetingId, noteId, body, visibility } = n.data;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const returning = `returning id, revision, to_json(updated_at) #>> '{}' as "updatedAt"`;
    const r = noteId
      ? await q.query<{ id: string; revision: number; updatedAt: string }>(
          `update public.meeting_notes set body = $3, visibility = $4 where id = $1 and session_id = $2 ${returning}`,
          [noteId, meetingId, body, visibility],
        )
      : await q.query<{ id: string; revision: number; updatedAt: string }>(
          `insert into public.meeting_notes (session_id, workspace_id, body, visibility) values ($1, $2, $3, $4) ${returning}`,
          [meetingId, viewer.firm.id, body, visibility],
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
    if (error.code === "42501" || error.code === "23503") return { ok: false, message: "This meeting can't be found." };
    console.error("[spector] Note save refused", error);
    return { ok: false, message: NOTE_FAILED };
  }
  if (!data) return { ok: false, message: "Only the person who wrote these notes can change them." };
  return { ok: true, ...data };
}
