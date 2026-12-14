"use server";

import {
  defaultShown,
  isCalendarColor,
  isCalendarDate,
  isCalendarId,
  parseEventInput,
  type CalendarColor,
  type CalendarId,
  type EventInput,
  type EventInputField,
} from "@spector/core";
import { refresh } from "next/cache";
import { z } from "zod";
import { listCalendars } from "@/server/calendar/week";
import type { Queryable } from "@spector/db";
import { type DbError, tryAsViewer } from "@/server/sql";
import type { Viewer } from "@/server/viewer";

/*
 * The calendar list: which calendars a person shows, in what colour, and the matters they add. Each person's own
 * (calendar_list's policies keep it theirs); the page refreshes after each change.
 */

export type CalendarResult = { ok: true } | { ok: false; message: string };

const FAILED: CalendarResult = { ok: false, message: "Couldn't change the calendar list. Try again." };
const UNKNOWN: CalendarResult = { ok: false, message: "That calendar isn't in your list." };

/** Shows or hides a calendar in the list. */
export async function setCalendarShown(calendar: CalendarId, shown: boolean): Promise<CalendarResult> {
  if (!isCalendarId(calendar) || typeof shown !== "boolean") return UNKNOWN;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    if (!(await inList(q, viewer, calendar))) return false;
    await q.query(
      `insert into public.calendar_list (workspace_id, calendar, shown) values ($1, $2, $3)
       on conflict (user_id, workspace_id, calendar) do update set shown = excluded.shown, updated_at = now()`,
      [viewer.firm.id, calendar, shown],
    );
    return true;
  });
  if (!error && !data) return UNKNOWN;
  return done(error, "show or hide a calendar");
}

/** Shows this calendar and hides every other in the list. */
export async function showOnly(calendar: CalendarId): Promise<CalendarResult> {
  if (!isCalendarId(calendar)) return UNKNOWN;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const list = await listCalendars(q, viewer);
    if (!list.some((c) => c.id === calendar)) return false;
    await q.query(
      `insert into public.calendar_list (workspace_id, calendar, shown)
       select $1, c, c = $2 from unnest($3::text[]) as c
       on conflict (user_id, workspace_id, calendar) do update set shown = excluded.shown, updated_at = now()`,
      [viewer.firm.id, calendar, list.map((c) => c.id)],
    );
    return true;
  });
  if (!error && !data) return UNKNOWN;
  return done(error, "show only one calendar");
}

/** Gives a calendar a colour from the palette. A calendar not yet in the list keeps whether it's shown. */
export async function setCalendarColor(calendar: CalendarId, color: CalendarColor): Promise<CalendarResult> {
  if (!isCalendarId(calendar)) return UNKNOWN;
  if (!isCalendarColor(color)) return { ok: false, message: "Pick one of the calendar colours." };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    if (!(await inList(q, viewer, calendar))) return false;
    await q.query(
      `insert into public.calendar_list (workspace_id, calendar, shown, color) values ($1, $2, $3, $4)
       on conflict (user_id, workspace_id, calendar) do update set color = excluded.color, updated_at = now()`,
      [viewer.firm.id, calendar, defaultShown(calendar), color],
    );
    return true;
  });
  if (!error && !data) return UNKNOWN;
  return done(error, "change a calendar's colour");
}

/** Adds a matter's calendar, shown, at the end of the list: only a matter the person may read. */
export async function addMatterCalendar(matterId: string): Promise<CalendarResult> {
  if (!z.uuid().safeParse(matterId).success) return { ok: false, message: "That matter can't be found." };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const readable = await q.query("select 1 from public.matters where id = $1 and workspace_id = $2 and deleted_at is null", [matterId, viewer.firm.id]);
    if (readable.rows.length === 0) return false;
    await q.query(
      `insert into public.calendar_list (workspace_id, calendar, shown, position)
       select $1, $2, true, coalesce(max(position), 0) + 1 from public.calendar_list where workspace_id = $1
       on conflict (user_id, workspace_id, calendar) do update set shown = true, updated_at = now()`,
      [viewer.firm.id, `matter:${matterId}`],
    );
    return true;
  });
  if (!error && !data) return { ok: false, message: "That matter can't be found." };
  return done(error, "add a matter's calendar");
}

/** Takes a matter's calendar out of the list. */
export async function removeMatterCalendar(matterId: string): Promise<CalendarResult> {
  if (!z.uuid().safeParse(matterId).success) return UNKNOWN;
  const { error } = await tryAsViewer((q, viewer) =>
    q.query("delete from public.calendar_list where workspace_id = $1 and calendar = $2", [viewer.firm.id, `matter:${matterId}`]),
  );
  return done(error, "remove a matter's calendar");
}

/**
 * Whether a calendar is in the person's list: theirs, a member's, or a matter they added and may still read. A
 * change to anything else is refused, so a row never names a matter behind a wall or someone outside the firm.
 */
async function inList(q: Queryable, viewer: Viewer, calendar: CalendarId): Promise<boolean> {
  return (await listCalendars(q, viewer)).some((c) => c.id === calendar);
}

function done(error: unknown, what: string): CalendarResult {
  if (error) {
    console.error(`[spector] Couldn't ${what}`, error);
    return FAILED;
  }
  refresh();
  return { ok: true };
}

// ───────────────────────────── events (M2, Slice 2) ─────────────────────────────
// Create, change, move, delete and restore. Row-level security keeps every change to the organizer's own events
// and to matters they can read; when nothing changes, the reason is read back and said in the person's words.

export type EventResult = { ok: true } | { ok: false; message: string; field?: EventInputField };

const EVENT_FAILED = "Couldn't save the event. Try again.";
const NOT_FOUND = "That event can't be found.";
const EVENT_ID = z.uuid();
const RESTORE_DAYS = 30;

/** Creates an event on the signed-in person's calendar. */
export async function createEvent(raw: unknown): Promise<{ ok: true; id: string } | { ok: false; message: string; field?: EventInputField }> {
  const parsed = parseEventInput(raw);
  if (!parsed.ok) return parsed;
  const v = parsed.value;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query<{ id: string }>(
      `insert into public.events (workspace_id, ${COLUMNS.join(", ")})
       values ($1, ${COLUMNS.map((_, i) => `$${i + 2}`).join(", ")}) returning id`,
      [viewer.firm.id, ...values(v)],
    );
    return r.rows[0]!.id;
  });
  if (error) return refused(error, "create an event");
  refresh();
  return { ok: true, id: data };
}

/** Changes every field of an event its organizer opened in the editor. */
export async function updateEvent(id: string, raw: unknown): Promise<EventResult> {
  if (!EVENT_ID.safeParse(id).success) return { ok: false, message: NOT_FOUND };
  const parsed = parseEventInput(raw);
  if (!parsed.ok) return parsed;
  return change(
    id,
    `update public.events set ${COLUMNS.map((c, i) => `${c} = $${i + 3}`).join(", ")}
     where id = $1 and workspace_id = $2 and deleted_at is null returning id`,
    values(parsed.value),
    "change an event",
  );
}

/** Moves or resizes an event: new times for a timed one, new dates for an all-day one. */
export async function moveEvent(
  id: string,
  to: { startsAt: string; endsAt: string } | { startDate: string; endDate: string },
): Promise<EventResult> {
  if (!EVENT_ID.safeParse(id).success) return { ok: false, message: NOT_FOUND };
  if (to && "startsAt" in to) {
    const starts = Date.parse(to.startsAt);
    const ends = Date.parse(to.endsAt);
    if (Number.isNaN(starts) || Number.isNaN(ends) || ends <= starts) return { ok: false, message: "Ends before it starts" };
    return change(
      id,
      "update public.events set starts_at = $3, ends_at = $4 where id = $1 and workspace_id = $2 and deleted_at is null and not all_day returning id",
      [new Date(starts).toISOString(), new Date(ends).toISOString()],
      "move an event",
    );
  }
  if (!to || !isCalendarDate(to.startDate) || !isCalendarDate(to.endDate) || to.endDate <= to.startDate) {
    return { ok: false, message: "Ends before it starts" };
  }
  return change(
    id,
    "update public.events set start_date = $3, end_date = $4 where id = $1 and workspace_id = $2 and deleted_at is null and all_day returning id",
    [to.startDate, to.endDate],
    "move an event",
  );
}

/** Deletes an event: it leaves the calendar and waits in the trash for 30 days. */
export async function deleteEvent(id: string): Promise<EventResult> {
  if (!EVENT_ID.safeParse(id).success) return { ok: false, message: NOT_FOUND };
  return change(
    id,
    "update public.events set deleted_at = now() where id = $1 and workspace_id = $2 and deleted_at is null returning id",
    [],
    "delete an event",
  );
}

/** Brings back an event deleted in the last 30 days. */
export async function restoreEvent(id: string): Promise<EventResult> {
  if (!EVENT_ID.safeParse(id).success) return { ok: false, message: NOT_FOUND };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query(
      `update public.events set deleted_at = null
       where id = $1 and workspace_id = $2 and deleted_at > now() - make_interval(days => $3) returning id`,
      [id, viewer.firm.id, RESTORE_DAYS],
    );
    if (r.rows.length > 0) return null;
    const [gone] = (
      await q.query<{ organizer_id: string; name: string; old: boolean | null }>(
        `select e.organizer_id, coalesce(nullif(p.display_name, ''), p.email, 'its organizer') as name,
                e.deleted_at <= now() - make_interval(days => $3) as old
         from public.events e left join public.profiles p on p.id = e.organizer_id
         where e.id = $1 and e.workspace_id = $2`,
        [id, viewer.firm.id, RESTORE_DAYS],
      )
    ).rows;
    if (!gone) return NOT_FOUND;
    if (gone.organizer_id !== viewer.id) return organizerOnly(gone.name);
    if (gone.old) return `This event was deleted more than ${RESTORE_DAYS} days ago, so it can't be restored.`;
    return null;
  });
  if (error) return refused(error, "restore an event");
  if (data) return { ok: false, message: data };
  refresh();
  return { ok: true };
}

/** The table's columns in the order `values` gives them. */
const COLUMNS = [
  "kind",
  "title",
  "all_day",
  "starts_at",
  "ends_at",
  "start_date",
  "end_date",
  "time_zone",
  "location",
  "video_url",
  "client_id",
  "matter_id",
  "visibility",
  "description",
  "court",
  "judge",
  "courtroom",
  "deponent",
  "court_reporter",
] as const;

function values(v: EventInput): unknown[] {
  return [
    v.kind,
    v.title,
    v.allDay,
    v.startsAt,
    v.endsAt,
    v.startDate,
    v.endDate,
    v.timeZone,
    v.location,
    v.videoUrl,
    v.clientId,
    v.matterId,
    v.visibility,
    v.description,
    v.court,
    v.judge,
    v.courtroom,
    v.deponent,
    v.courtReporter,
  ];
}

const organizerOnly = (name: string) => `Only ${name} can change this event.`;

/**
 * Runs one update of a live event ($1 its id, $2 the firm, then `params`). When no row changes, says why: someone
 * else organizes it, or there's no such event the person can read.
 */
async function change(id: string, sql: string, params: unknown[], what: string): Promise<EventResult> {
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query(sql, [id, viewer.firm.id, ...params]);
    if (r.rows.length > 0) return null;
    const [live] = (
      await q.query<{ organizer_id: string; name: string }>(
        `select e.organizer_id, coalesce(nullif(p.display_name, ''), p.email, 'its organizer') as name
         from public.events e left join public.profiles p on p.id = e.organizer_id
         where e.id = $1 and e.workspace_id = $2 and e.deleted_at is null`,
        [id, viewer.firm.id],
      )
    ).rows;
    if (!live) return NOT_FOUND;
    return live.organizer_id === viewer.id ? EVENT_FAILED : organizerOnly(live.name);
  });
  if (error) return refused(error, what);
  if (data) return { ok: false, message: data };
  refresh();
  return { ok: true };
}

/** A refusal from the database, in the person's words. */
function refused(error: DbError, what: string): { ok: false; message: string; field?: EventInputField } {
  // An unreadable or missing matter or client: the form says so by that field.
  if (error.code === "23503") {
    return error.constraint?.includes("client")
      ? { ok: false, field: "clientId", message: "That client can't be found." }
      : { ok: false, field: "matterId", message: "That matter can't be found." };
  }
  if (error.code === "23514" && !error.constraint) return { ok: false, message: error.message };
  console.error(`[spector] Couldn't ${what}`, error);
  return { ok: false, message: EVENT_FAILED };
}
