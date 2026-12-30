"use server";

import {
  defaultShown,
  followDay,
  isCalendarColor,
  isCalendarDate,
  isCalendarId,
  MAX_GUEST_NOTE,
  parseCalendarPrefs,
  parseEventInput,
  parseWorkingHours,
  PRIVATE_DEADLINE,
  rangeFor,
  ruleText,
  shiftSeries,
  splitSeries,
  triggerMoves,
  zonedParts,
  type OnTrigger,
  type TriggerMove,
  type CalendarColor,
  type CalendarId,
  type CalendarPrefsField,
  type EventInput,
  type DayOf,
  type EventInputField,
  type GuestResponse,
  type WorkingHoursField,
  ICS_MAX_LENGTH,
} from "@spector/core";
import { refresh } from "next/cache";
import { z } from "zod";
import { viewOnlyWords } from "@/server/crm/view-only";
import { importCalendarFile, type ImportResult } from "@/server/calendar/ics";
import { calendarPrefsOn } from "@/server/calendar/preferences";
import { busyOccurrences, instantsOf } from "@/server/calendar/series";
import {
  COPIED_COLUMNS,
  deleteAgain,
  deletedDays,
  dropChanges,
  EVENT_COLUMNS,
  EXCEPTION_COLUMNS,
  eventValues,
  findOccurrence,
  insertException,
  insertSplit,
  readLite,
  repeatsUntil,
  saveGuests,
  SCOPES,
  setRule,
  timesOf,
  type EventUndo,
  type MoveTo,
  type Scope,
  type Target,
} from "@/server/calendar/series-edit";
import { listCalendars, memberHours } from "@/server/calendar/week";
import type { Queryable } from "@spector/db";
import { type DbError, rows, tryAsViewer } from "@/server/sql";
import type { Viewer } from "@/server/viewer";

export type { EventUndo, Scope } from "@/server/calendar/series-edit";
export type { ImportDifference, ImportResult } from "@/server/calendar/ics";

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
  if (!isCalendarColor(color)) return { ok: false, message: "Pick one of the calendar colors." };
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

/** A change to a repeating event says how to undo it, when Undo can put the rows back exactly. */
export type EventResult = { ok: true; undo?: EventUndo } | EventFailure;
type EventFailure = { ok: false; message: string; field?: EventInputField };

const EVENT_FAILED = "Couldn't save the event. Try again.";
/** Someone else changed the same occurrence of a series in the same moment, and theirs landed first. */
const JUST_CHANGED = "This event just changed. Reload to see it.";
const NOT_FOUND = "That event can't be found.";
const EVENT_ID = z.uuid();
const RESTORE_DAYS = 30;

/** Creates an event on the signed-in person's calendar. */
export async function createEvent(raw: unknown): Promise<{ ok: true; id: string } | { ok: false; message: string; field?: EventInputField }> {
  const parsed = parseEventInput(raw);
  if (!parsed.ok) return parsed;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    // A deadline's responsible attorney is the person making it, unless they chose someone.
    const v = parsed.value.kind === "deadline" ? { ...parsed.value, responsibleId: parsed.value.responsibleId ?? viewer.id } : parsed.value;
    if (v.backupId && v.backupId === v.responsibleId) return SAME_BACKUP;
    const guests = guestsFor(v, viewer);
    const refusal = await guestRefusal(q, viewer.firm.id, guests, v);
    if (refusal) return refusal;
    const r = await q.query<{ id: string }>(
      `insert into public.events (workspace_id, ${EVENT_COLUMNS.join(", ")})
       values ($1, ${EVENT_COLUMNS.map((_, i) => `$${i + 2}`).join(", ")}) returning id`,
      [viewer.firm.id, ...eventValues(v)],
    );
    const id = r.rows[0]!.id;
    await saveGuests(q, viewer.firm.id, id, guests);
    return id;
  });
  if (error) return refused(error, "create an event");
  if (typeof data !== "string") return data;
  refresh();
  return { ok: true, id: data };
}

const SAME_BACKUP = { ok: false as const, field: "backupId" as const, message: "Choose a different backup" };

/**
 * Changes every field of an event opened in the editor. For a deadline whose trigger date changed, `move` names the
 * other deadlines on the trigger to move with it (as `deadlineMoves` listed them): each is worked out again here and
 * moved in the same transaction, if the person may change it. For a repeating event, `scope` and `at` (the occurrence's
 * key) say which events change: this one, this and following, or all.
 */
export async function updateEvent(id: string, raw: unknown, options: { move?: string[]; scope?: Scope; at?: string } = {}): Promise<EventResult> {
  if (!EVENT_ID.safeParse(id).success) return { ok: false, message: NOT_FOUND };
  const parsed = parseEventInput(raw);
  if (!parsed.ok) return parsed;
  const v = parsed.value;
  if (v.backupId && v.backupId === v.responsibleId) return SAME_BACKUP;
  const o = seriesOptions(options);
  if (typeof o === "string") return { ok: false, message: o };
  const repeating = await changeOccurrence(id, o, "change an event", async (q, viewer, t, scope) => {
    const refusal = await guestRefusal(q, viewer.firm.id, guestsFor(v, viewer), v, (t.exception ?? t.series).id);
    return refusal ?? updateOccurrence(q, viewer, t, scope, v);
  });
  if (repeating !== "single") return repeating;
  const move = Array.isArray(options?.move) ? options.move.filter((m) => EVENT_ID.safeParse(m).success && m !== id).slice(0, 200) : [];
  const moving = move.length > 0 && v.kind === "deadline" && v.triggerDate !== null;
  return change(
    id,
    `update public.events set ${EVENT_COLUMNS.map((c, i) => `${c} = $${i + 3}`).join(", ")}
     where id = $1 and workspace_id = $2 and deleted_at is null returning id`,
    eventValues(v),
    "change an event",
    {
      check: (q, viewer) => guestRefusal(q, viewer.firm.id, guestsFor(v, viewer), v, id),
      after: async (q, viewer, before) => {
          await saveGuests(q, viewer.firm.id, id, guestsFor(v, viewer));
          if (!moving || !before?.triggerDate || before.triggerDate === v.triggerDate || !before.matterId) return;
          const listed = await onTrigger(q, viewer.firm.id, id, before);
          const chosen = listed.filter((d) => move.includes(d.id));
          await moveOnTrigger(q, viewer.firm.id, chosen, before.triggerDate, v.triggerDate!);
        },
    },
  );
}

/** The guests to save: everyone chosen but the organizer, who is never their own guest. */
const guestsFor = (v: EventInput, viewer: Viewer) => v.guestIds.filter((g) => g !== viewer.id);

/**
 * Why a guest list can't be saved, said by the Guests field: someone outside the firm, or someone who can't open the
 * event's matter (or its client, when it has no matter), since an invitation would show them what's behind the wall.
 * A matter or client the person can't read themselves is left for the save to refuse, so this says nothing about it.
 * A guest already on the event (`eventId`) who has since left the firm stays on it: only new guests must be members.
 */
async function guestRefusal(q: Queryable, firmId: string, guests: string[], v: EventInput, eventId?: string): Promise<EventFailure | null> {
  if (guests.length === 0) return null;
  const linked = v.matterId ? { sql: "select 1 from public.matters where id = $1 and deleted_at is null", id: v.matterId } : v.clientId ? { sql: "select 1 from public.clients where id = $1", id: v.clientId } : null;
  if (linked && (await q.query(linked.sql, [linked.id])).rows.length === 0) return null;
  const r = await q.query<{ name: string | null; member: boolean; invited: boolean; can: boolean }>(
    `select coalesce(nullif(p.display_name, ''), p.email) as name, m.user_id is not null as member,
            exists (select 1 from public.event_guests eg where eg.event_id = $5 and eg.user_id = g.id) as invited,
            private.linked_visible_to(g.id, $1, $2, $3) as can
     from unnest($4::uuid[]) with ordinality as g (id, n)
     left join public.workspace_members m on m.workspace_id = $1 and m.user_id = g.id
     left join public.profiles p on p.id = g.id
     order by g.n`,
    [firmId, v.matterId ? null : v.clientId, v.matterId, guests, eventId ?? null],
  );
  if (r.rows.some((g) => !g.member && !g.invited)) return { ok: false, field: "guestIds", message: OUTSIDE_FIRM };
  const walled = r.rows.filter((g) => g.member && !g.can).map((g) => g.name ?? "A guest");
  if (walled.length === 0) return null;
  const who = walled.length === 1 ? walled[0] : `${walled.slice(0, -1).join(", ")} and ${walled.at(-1)}`;
  return { ok: false, field: "guestIds", message: `${who} can't open this ${v.matterId ? "matter" : "client"}, so they can't be invited.` };
}

const OUTSIDE_FIRM = "Choose guests from the firm";

/** Yes, No and Maybe; and unanswered again, which only Undo asks for. */
const ANSWERS = ["yes", "no", "maybe", "needs_action"] as const;

const NOT_INVITED = "You aren't invited to this event.";

/**
 * Answers an invitation: Yes, No or Maybe, with a note for the organizer. A note left out keeps the one already there;
 * an empty one clears it. The organizer hears about a changed answer (the database sends it). For a repeating event,
 * `scope` "this" with `at` answers one occurrence (unanswered again puts it back to the answer to the series), and
 * "all" answers the series, every occurrence with it; either says how to undo it.
 */
export async function respond(
  id: string,
  response: (typeof ANSWERS)[number],
  note?: string,
  options?: { at?: string; scope?: "this" | "all" },
): Promise<EventResult> {
  if (!EVENT_ID.safeParse(id).success) return { ok: false, message: NOT_FOUND };
  if (!(ANSWERS as readonly unknown[]).includes(response)) return { ok: false, message: "Choose Yes, No or Maybe." };
  if (note !== undefined && typeof note !== "string") return { ok: false, message: "Check the note" };
  const text = note?.trim();
  if (text !== undefined && text.length > MAX_GUEST_NOTE) return { ok: false, message: `Keep the note to ${MAX_GUEST_NOTE} characters` };
  const o = seriesOptions(options);
  if (typeof o === "string" || o.scope === "following") return { ok: false, message: typeof o === "string" ? o : SCOPE_UNKNOWN };
  const { data, error } = await tryAsViewer(async (q, viewer): Promise<EventUndo | string | null> => {
    let target = id;
    if (o.at !== undefined || o.scope !== undefined) {
      const t = await findOccurrence(q, viewer.firm.id, id, o.at);
      if (!t) return NOT_FOUND;
      if (t !== "single") {
        if ((o.scope ?? "this") === "all") target = t.series.id;
        else if (t.exception) target = t.exception.id;
        else return answerOne(q, viewer, t, response, text);
      }
    }
    const before = (
      await q.query<{ response: GuestResponse; note: string | null; series: boolean; repeating: boolean }>(
        `select g.response, g.note, e.recurrence is not null as series, e.recurrence is not null or e.series_id is not null as repeating
         from public.event_guests g join public.events e on e.id = g.event_id
         where g.event_id = $1 and g.workspace_id = $2 and g.user_id = $3 and e.deleted_at is null`,
        [target, viewer.firm.id, viewer.id],
      )
    ).rows[0];
    if (!before) return NOT_INVITED;
    // Answering a series answers every occurrence, changed ones too, so Undo puts back the answers to single ones.
    const singles = before.series
      ? (
          await q.query<{ at: string; response: GuestResponse; note: string | null }>(
            `select occurrence as at, response::text as response, note from public.event_occurrence_answers where event_id = $1 and user_id = $2
             union all
             select e.occurrence, g.response::text, g.note from public.event_guests g join public.events e on e.id = g.event_id
             where e.series_id = $1 and e.deleted_at is null and g.user_id = $2
             order by 1`,
            [target, viewer.id],
          )
        ).rows
      : [];
    await q.query(
      `update public.event_guests g set response = $3, note = case when $4::boolean then nullif($5, '') else g.note end
       where g.event_id = $1 and g.workspace_id = $2 and g.user_id = $6`,
      [target, viewer.firm.id, response, text !== undefined, text ?? "", viewer.id],
    );
    return before.repeating ? { answer: { id: target, response: before.response, note: before.note, ...(singles.length ? { occurrences: singles } : {}) } } : null;
  });
  if (error) {
    console.error("[spector] Couldn't answer an invitation", error);
    return { ok: false, message: "Couldn't save your answer. Try again." };
  }
  if (typeof data === "string") return { ok: false, message: data };
  refresh();
  return data ? { ok: true, undo: data } : { ok: true };
}

/** A guest's answer to one occurrence, kept beside the series; unanswered again takes it away. */
async function answerOne(q: Queryable, viewer: Viewer, t: Target, response: (typeof ANSWERS)[number], text: string | undefined): Promise<EventUndo | string> {
  const invited = await q.query("select 1 from public.event_guests where event_id = $1 and user_id = $2", [t.series.id, viewer.id]);
  if (invited.rows.length === 0) return NOT_INVITED;
  const before = (
    await q.query<{ response: Exclude<GuestResponse, "needs_action">; note: string | null }>(
      "select response, note from public.event_occurrence_answers where event_id = $1 and user_id = $2 and occurrence = $3",
      [t.series.id, viewer.id, t.key],
    )
  ).rows[0];
  if (response === "needs_action") {
    await q.query("delete from public.event_occurrence_answers where event_id = $1 and user_id = $2 and occurrence = $3", [t.series.id, viewer.id, t.key]);
  } else {
    await q.query(
      `insert into public.event_occurrence_answers (event_id, workspace_id, occurrence, user_id, response, note) values ($1, $2, $3, $4, $5, $6)
       on conflict (event_id, user_id, occurrence) do update set response = excluded.response, note = excluded.note`,
      [t.series.id, viewer.firm.id, t.key, viewer.id, response, text === undefined ? (before?.note ?? null) : text || null],
    );
  }
  return { answer: { id: t.series.id, at: t.key, response: before?.response ?? null, note: before?.note ?? null } };
}

export type HoursResult = { ok: true } | { ok: false; message: string; field?: WorkingHoursField };

/** Saves the signed-in person's working hours: their zone, days, and start and end on that clock. */
export async function saveWorkingHours(raw: unknown): Promise<HoursResult> {
  const parsed = parseWorkingHours(raw);
  if (!parsed.ok) return parsed;
  const h = parsed.value;
  const { error } = await tryAsViewer((q, viewer) =>
    q.query(
      `insert into public.calendar_settings (workspace_id, time_zone, work_days, work_start, work_end)
       values ($1, $2, $3::smallint[], $4::time, $5::time)
       on conflict (workspace_id, user_id) do update
         set time_zone = excluded.time_zone, work_days = excluded.work_days, work_start = excluded.work_start, work_end = excluded.work_end`,
      [viewer.firm.id, h.timeZone, h.days, h.start, h.end],
    ),
  );
  if (error) {
    console.error("[spector] Couldn't save working hours", error);
    return { ok: false, message: "Couldn't save your working hours. Try again." };
  }
  refresh();
  return { ok: true };
}

export type PrefsResult = { ok: true } | { ok: false; message: string; field?: CalendarPrefsField };

/** Saves the signed-in person's calendar settings: week start, clock, their own zone and a second one. */
export async function saveCalendarPrefs(raw: unknown): Promise<PrefsResult> {
  const parsed = parseCalendarPrefs(raw);
  if (!parsed.ok) return parsed;
  const p = parsed.value;
  const { error } = await tryAsViewer((q, viewer) =>
    q.query(
      `insert into public.calendar_preferences (workspace_id, week_start, clock, time_zone, second_time_zone)
       values ($1, $2, $3, $4, $5)
       on conflict (workspace_id, user_id) do update
         set week_start = excluded.week_start, clock = excluded.clock, time_zone = excluded.time_zone, second_time_zone = excluded.second_time_zone`,
      [viewer.firm.id, p.weekStart, p.clock, p.timeZone, p.secondTimeZone],
    ),
  );
  if (error) {
    console.error("[spector] Couldn't save calendar settings", error);
    return { ok: false, message: "Couldn't save your settings. Try again." };
  }
  refresh();
  return { ok: true };
}

/** A person as Find a time lays them out: their hours, and when they're busy that day. Never what they're doing, only whether they're out of office. */
export interface FindTimePerson extends DayOf {
  id: string;
}

/** A row of member_busy: one busy event, or a series once with its rule, its exceptions' keys and whether the person attends. */
type MemberBusyRow = {
  member_id: string;
  starts_at: string | Date;
  ends_at: string | Date;
  away: boolean;
  all_day: boolean;
  start_date: string | null;
  end_date: string | null;
  time_zone: string;
  recurrence: string | null;
  skips: string[];
  attends: boolean;
  attending: Record<string, boolean> | null;
};

/** The most people Find a time lays side by side. */
const FIND_TIME_MAX = 20;


// ───────────────────────────── import (M2, Slice 5d) ─────────────────────────────

const ImportBody = z.object({ text: z.string().max(ICS_MAX_LENGTH), matterId: z.uuid().nullable() });

/**
 * Imports a calendar file (.ics) onto the person's own calendar, or a matter's: the server reads the file again
 * rather than trusting what the browser previewed. Times without a zone are on the person's clock.
 */
export async function importEvents(raw: unknown): Promise<ImportResult> {
  const body = ImportBody.safeParse(raw);
  if (!body.success) return { ok: false, field: "file", message: "The file is too large to read. Export a shorter range and try again." };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const prefs = await calendarPrefsOn(q, viewer);
    return importCalendarFile(q, viewer, body.data.text, body.data.matterId, prefs.timeZone, prefs.clock);
  });
  if (error) {
    console.error("[spector] Couldn't import a calendar file", error);
    return { ok: false, message: "Couldn't import the file. Try again." };
  }
  if (data.ok && data.imported) refresh();
  return data;
}

const MoveBody = z.union([z.object({ startsAt: z.string(), endsAt: z.string() }), z.object({ startDate: z.string(), endDate: z.string() })]);
const AcceptBody = z
  .array(z.object({ id: z.uuid(), at: z.string().max(24).optional(), from: MoveBody, to: MoveBody, deadlines: z.array(z.uuid()).max(200) }))
  .min(1)
  .max(200);

/** Said in the dialog, with everything left as it was. */
class NotMoved extends Error {}

/**
 * Takes the file's time for the events chosen after an import, with the deadlines chosen under each, all of it or
 * none: only the person's own events, and only while each is still where the dialog showed it.
 */
export async function acceptImportedMoves(raw: unknown): Promise<{ ok: true; events: number; deadlines: number } | { ok: false; message: string }> {
  const body = AcceptBody.safeParse(raw);
  if (!body.success) return { ok: false, message: "Choose what to move." };
  let words: string | null = null;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const stop = (message: string) => {
      words = message;
      return new NotMoved(message);
    };
    let deadlines = 0;
    for (const m of body.data) {
      const [from, to] = [moveTimes(m.from), moveTimes(m.to)];
      if (!from || !to) throw stop("Ends before it starts");
      const [e] = await rows<{ title: string; matterId: string | null; timeZone: string; organizerId: string }>(
        q,
        `select title, matter_id as "matterId", time_zone as "timeZone", organizer_id as "organizerId" from public.events
         where id = $1 and workspace_id = $2 and deleted_at is null for update`,
        [m.id, viewer.firm.id],
      );
      const t = e && e.organizerId === viewer.id ? await findOccurrence(q, viewer.firm.id, m.id, m.at) : null;
      if (!e || !t || (t === "single") !== (m.at === undefined)) throw stop(NOT_FOUND);
      const now = t === "single" ? await readLite(q, viewer.firm.id, m.id) : (t.exception ?? t.original);
      if (!now || !sameMoment(now, from)) throw stop(`${e.title} has changed since. Import the file again to see where it is now.`);
      if (t === "single") {
        await q.query("update public.events set starts_at = $3, ends_at = $4, start_date = $5, end_date = $6 where id = $1 and workspace_id = $2", [m.id, viewer.firm.id, ...timesOf(to)]);
      } else {
        const refusal = await moveOccurrence(q, viewer, t, "this", to);
        if (refusal && "ok" in refusal) throw stop(refusal.message);
      }
      const [day, next] = [dayOf(from, e.timeZone), dayOf(to, e.timeZone)];
      if (m.deadlines.length === 0 || !e.matterId || day === next) continue;
      const chosen = await rows<OnTrigger>(
        q,
        `select e.id, e.title, to_char(coalesce(e.start_date, (e.starts_at at time zone w.timezone)::date), 'YYYY-MM-DD') as date, e.count_days as "countDays"
         from public.events e join public.workspaces w on w.id = e.workspace_id
         where e.workspace_id = $1 and e.id = any($2::uuid[]) and e.kind = 'deadline' and e.deleted_at is null and e.done_at is null
           and e.matter_id = $3 and e.trigger_date = $4::date`,
        [viewer.firm.id, m.deadlines, e.matterId, day],
      );
      if (chosen.length !== new Set(m.deadlines).size || !(await moveOnTrigger(q, viewer.firm.id, chosen, day, next))) {
        throw stop(`A deadline counted from ${e.title} has changed since. Import the file again to see where it is now.`);
      }
      deadlines += chosen.length;
    }
    return { events: body.data.length, deadlines };
  });
  if (error) {
    if (words) return { ok: false, message: words };
    return { ok: false, message: refused(error, "accept an imported time").message };
  }
  refresh();
  return { ok: true, ...data };
}

/** The same times, however an instant is written. */
const sameMoment = (a: Times, b: Times) => {
  const at = (iso: string | null) => (iso === null ? null : Date.parse(iso));
  return at(a.startsAt) === at(b.startsAt) && at(a.endsAt) === at(b.endsAt) && a.startDate === b.startDate && a.endDate === b.endDate;
};

/** Moves these deadlines with what they count from, from one day to another; false when one of them wasn't the person's to move. */
async function moveOnTrigger(q: Queryable, firm: string, chosen: OnTrigger[], from: string, to: string): Promise<boolean> {
  let moved = 0;
  for (const m of triggerMoves(chosen, from, to)) {
    const r = await q.query(
      `update public.events set trigger_date = $3::date,
         start_date = case when all_day then $4::date end, end_date = case when all_day then end_date + ($4::date - start_date) end,
         starts_at = case when all_day then null else starts_at + make_interval(days => $4::date - $5::date) end,
         ends_at = case when all_day then null else ends_at + make_interval(days => $4::date - $5::date) end
       where id = $1 and workspace_id = $2 and deleted_at is null and kind = 'deadline' returning id`,
      [m.id, firm, to, m.to, m.from],
    );
    moved += r.rows.length;
  }
  return moved === chosen.length;
}

/**
 * Each firm member's working hours and busy times on a day (the firm's day, midnight to midnight), in the order
 * asked: what Find a time and Meet with lay out. Busy times are the events they organize or are invited to and
 * haven't declined, whoever can read them; anyone not in the firm is left out.
 */
export async function findTime(
  day: string,
  members: string[],
  /** The event being edited: it isn't busy time against itself. */
  except?: string,
  /** The occurrence of that series being edited, by its key: only it is left out. */
  exceptAt?: string,
): Promise<{ ok: true; people: FindTimePerson[] } | { ok: false; message: string }> {
  if (!isCalendarDate(day)) return { ok: false, message: "Choose a day." };
  if (!Array.isArray(members) || members.some((m) => !EVENT_ID.safeParse(m).success)) return { ok: false, message: "Choose people from the firm." };
  if (except !== undefined && !EVENT_ID.safeParse(except).success) return { ok: false, message: "That event can't be found." };
  if (exceptAt !== undefined && (except === undefined || typeof exceptAt !== "string" || exceptAt.length > 24)) return { ok: false, message: "That event can't be found." };
  const ids = [...new Set(members)];
  if (ids.length > FIND_TIME_MAX) return { ok: false, message: `Find a time for up to ${FIND_TIME_MAX} people at once.` };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    // The day is the person's, on the zone their calendar draws in.
    const { timeZone } = await calendarPrefsOn(q, viewer);
    const range = rangeFor([day], timeZone);
    const [hours, busy] = await Promise.all([
      memberHours(q, viewer.firm.id, ids),
      q.query<MemberBusyRow>("select * from public.member_busy($1, $2::uuid[], $3, $4, $5, $6)", [viewer.firm.id, ids, range.from, range.to, except ?? null, exceptAt ?? null]),
    ]);
    // A series comes once; its occurrences on the day are worked out here, by each person's answers.
    const span = { ...range, timeZone };
    return hours.map(({ id, name, ...h }) => ({
      id,
      name,
      hours: h,
      busy: busy.rows
        .filter((b) => b.member_id === id)
        .flatMap((b) => busyOccurrences(b, span).map((o) => ({ ...instantsOf(o, timeZone), away: b.away })))
        .filter((b) => b.from < range.to && b.to > range.from)
        .sort((a, b) => a.from.localeCompare(b.from)),
    }));
  });
  if (error) {
    console.error("[spector] Couldn't find a time", error);
    return { ok: false, message: "Couldn't read everyone's calendars. Try again." };
  }
  return { ok: true, people: data };
}

/** One of the other deadlines on a trigger, where it would go, and whether the person may move it (else, who can). */
export interface TriggerMoveOption extends TriggerMove {
  canMove: boolean;
  who: string | null;
}

/**
 * The other live deadlines that count from this deadline's trigger (the same matter, the trigger's name and date),
 * each with where it goes if the trigger moves to `triggerDate`. None for a deadline with no trigger or no matter.
 */
export async function deadlineMoves(id: string, triggerDate: string): Promise<{ ok: true; moves: TriggerMoveOption[] } | { ok: false; message: string }> {
  if (!EVENT_ID.safeParse(id).success) return { ok: false, message: DEADLINE_NOT_FOUND };
  if (!isCalendarDate(triggerDate)) return { ok: false, message: "Choose the trigger date" };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const before = await triggerOf(q, viewer.firm.id, id);
    if (!before) return null;
    if (!before.triggerDate || !before.matterId) return [];
    const listed = await onTrigger(q, viewer.firm.id, id, before);
    const byId = new Map(listed.map((d) => [d.id, d]));
    return triggerMoves(listed, before.triggerDate, triggerDate).map((m) => {
      const d = byId.get(m.id)!;
      return { ...m, canMove: d.canMove, who: d.canMove ? null : d.organizerName };
    });
  });
  if (error) {
    console.error("[spector] Couldn't list a trigger's deadlines", error);
    return { ok: false, message: "Couldn't read the deadlines on this trigger. Try again." };
  }
  if (data === null) return { ok: false, message: DEADLINE_NOT_FOUND };
  return { ok: true, moves: data };
}

interface TriggerOf {
  matterId: string | null;
  triggerEvent: string | null;
  triggerDate: string | null;
}

/** A live deadline's matter and trigger as saved, or null. */
async function triggerOf(q: Queryable, firm: string, id: string): Promise<TriggerOf | null> {
  const r = await q.query<TriggerOf>(
    `select matter_id as "matterId", trigger_event as "triggerEvent", to_char(trigger_date, 'YYYY-MM-DD') as "triggerDate"
     from public.events where id = $1 and workspace_id = $2 and deleted_at is null and kind = 'deadline'`,
    [id, firm],
  );
  return r.rows[0] ?? null;
}

/** The other live deadlines on a trigger: the same matter, the same name (case and spaces aside) and date. */
async function onTrigger(q: Queryable, firm: string, id: string, t: TriggerOf) {
  const r = await q.query<{ id: string; title: string; date: string; countDays: number | null; canMove: boolean; organizerName: string }>(
    `select e.id, e.title, to_char(coalesce(e.start_date, (e.starts_at at time zone w.timezone)::date), 'YYYY-MM-DD') as date,
            e.count_days as "countDays",
            coalesce(e.organizer_id = auth.uid() or auth.uid() in (e.responsible_id, e.backup_id), false) as "canMove",
            coalesce(nullif(p.display_name, ''), p.email, 'its organizer') as "organizerName"
     from public.events e
     join public.workspaces w on w.id = e.workspace_id
     left join public.profiles p on p.id = e.responsible_id
     where e.workspace_id = $1 and e.id <> $2 and e.kind = 'deadline' and e.deleted_at is null
       and e.matter_id = $3 and e.trigger_date = $4::date and lower(btrim(e.trigger_event)) = lower(btrim($5))
     order by date, e.title, e.id
     limit 200`,
    [firm, id, t.matterId, t.triggerDate, t.triggerEvent ?? ""],
  );
  return r.rows;
}

const DEADLINE_NOT_FOUND = "That deadline can't be found.";

/** Marks a deadline done, or not: the database stamps who and when. */
export async function markDeadlineDone(id: string, done: boolean): Promise<EventResult> {
  if (!EVENT_ID.safeParse(id).success || typeof done !== "boolean") return { ok: false, message: DEADLINE_NOT_FOUND };
  return change(
    id,
    `update public.events set done_at = ${done ? "coalesce(done_at, now())" : "null"}
     where id = $1 and workspace_id = $2 and deleted_at is null and kind = 'deadline' returning id`,
    [],
    "mark a deadline done",
    { only: "deadline" },
  );
}

// ───────────────────────────── confirming a deadline (M2, Slice 7a) ─────────────────────────────

export type ConfirmResult =
  | { ok: true; verdict: "confirmed" | "disagree" }
  | { ok: false; message: string; field?: "date" | "basis"; stale?: boolean };

const ConfirmBody = z.object({
  id: z.uuid(),
  hash: z.string().regex(/^[0-9a-f]{32}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  basis: z.string().max(1000),
});

/**
 * An attorney's independent check of a critical deadline: the date they counted and what it rests on, against the
 * inputs their screen showed (`hash`). The database decides who may and records it; a different date is a
 * disagreement, which tells the responsible and backup attorneys and the matter's lead.
 */
export async function confirmDeadline(raw: unknown): Promise<ConfirmResult> {
  const body = ConfirmBody.safeParse(raw);
  if (!body.success) {
    const field = body.error.issues[0]?.path[0];
    if (field === "date") return { ok: false, field: "date", message: "Enter the date you counted." };
    if (field === "basis") return { ok: false, field: "basis", message: "Keep the basis to 1,000 characters." };
    return { ok: false, message: DEADLINE_NOT_FOUND };
  }
  const { id, hash, date, basis } = body.data;
  if (!basis.trim()) return { ok: false, field: "basis", message: "Say what the date rests on." };
  const { data, error } = await tryAsViewer((q) =>
    rows<{ verdict: "confirmed" | "disagree" }>(q, "select public.confirm_deadline($1, $2, $3::date, $4) as verdict", [id, hash, date, basis]),
  );
  if (error) return confirmFailed(error);
  refresh();
  return { ok: true, verdict: data[0]!.verdict };
}

function confirmFailed(error: DbError): ConfirmResult {
  // The database's own sentences say who may confirm and why not.
  if (error.code === "42501") return { ok: false, message: error.message };
  if (error.code === "55000") return { ok: false, message: error.message, stale: true };
  if (error.code === "P0002") return { ok: false, message: DEADLINE_NOT_FOUND };
  if (error.code === "23514") return { ok: false, message: error.message };
  console.error("[spector] Couldn't confirm a deadline", error);
  return { ok: false, message: "Couldn't confirm the date. Try again." };
}

/**
 * Moves or resizes an event: new times for a timed one, new dates for an all-day one. For a repeating event, `scope`
 * and `at` say which events move.
 */
export async function moveEvent(id: string, to: MoveTo, options?: { scope?: Scope; at?: string }): Promise<EventResult> {
  if (!EVENT_ID.safeParse(id).success) return { ok: false, message: NOT_FOUND };
  const when = moveTimes(to);
  if (!when) return { ok: false, message: "Ends before it starts" };
  const o = seriesOptions(options);
  if (typeof o === "string") return { ok: false, message: o };
  const repeating = await changeOccurrence(id, o, "move an event", (q, viewer, t, scope) => moveOccurrence(q, viewer, t, scope, when));
  if (repeating !== "single") return repeating;
  if (when.startsAt !== null) {
    return change(
      id,
      "update public.events set starts_at = $3, ends_at = $4 where id = $1 and workspace_id = $2 and deleted_at is null and not all_day returning id",
      [when.startsAt, when.endsAt],
      "move an event",
    );
  }
  return change(
    id,
    "update public.events set start_date = $3, end_date = $4 where id = $1 and workspace_id = $2 and deleted_at is null and all_day returning id",
    [when.startDate, when.endDate],
    "move an event",
  );
}

type Times = { startsAt: string | null; endsAt: string | null; startDate: string | null; endDate: string | null };

/** Where a move goes, as times (instants for a timed event, dates for an all-day one), or null when it ends before it starts. */
function moveTimes(to: MoveTo): Times | null {
  if (to && typeof to === "object" && "startsAt" in to) {
    const starts = Date.parse(to.startsAt);
    const ends = Date.parse(to.endsAt);
    if (Number.isNaN(starts) || Number.isNaN(ends) || ends <= starts) return null;
    return { startsAt: new Date(starts).toISOString(), endsAt: new Date(ends).toISOString(), startDate: null, endDate: null };
  }
  if (!to || !isCalendarDate(to.startDate) || !isCalendarDate(to.endDate) || to.endDate <= to.startDate) return null;
  return { startsAt: null, endsAt: null, startDate: to.startDate, endDate: to.endDate };
}

const toOf = (w: Times): MoveTo => (w.startsAt !== null ? { startsAt: w.startsAt, endsAt: w.endsAt! } : { startDate: w.startDate!, endDate: w.endDate! });
const dayOf = (w: Times, timeZone: string) => w.startDate ?? zonedParts(new Date(w.startsAt!), timeZone).date;
const sameTimes = (a: Times, b: Times) => a.startsAt === b.startsAt && a.endsAt === b.endsAt && a.startDate === b.startDate && a.endDate === b.endDate;
const daysFrom = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
/** Whether the editor's rule is the person's own: not the series' rule, nor that rule following the occurrence to a new day. */
const ownRule = (t: Target, v: EventInput, fromDay: string, toDay: string) =>
  v.recurrence !== t.series.recurrence && v.recurrence !== ruleText(followDay(t.s.rule, fromDay, toDay));
/** The columns "All events" always writes on the series: its times and rule. The rest only when the person changed them. */
const SERIES_TIMES = new Set<string>(["all_day", "starts_at", "ends_at", "start_date", "end_date", "time_zone", "recurrence", "repeats_until"]);
/** What a series and every occurrence changed on its own share: who may read them. */
const CONFIDENTIAL = ["visibility", "client_id", "matter_id"];

const SCOPE_UNKNOWN = "Choose which events to change.";
const ONE_OCCURRENCE_KIND = "A deadline or out of office can't be one occurrence of a series. Change the kind for all events.";
const REPEATS = new Set(["meeting", "hearing", "deposition", "consultation"]);

/** The scope and occurrence a change asks for, or why they can't be read. */
function seriesOptions(options: unknown): { scope?: Scope; at?: string } | string {
  if (options === undefined || options === null) return {};
  if (typeof options !== "object") return SCOPE_UNKNOWN;
  const { scope, at } = options as Record<string, unknown>;
  if (scope !== undefined && !SCOPES.includes(scope as Scope)) return SCOPE_UNKNOWN;
  if (at !== undefined && (typeof at !== "string" || at.length > 24)) return NOT_FOUND;
  return { scope: scope as Scope | undefined, at: at as string | undefined };
}

/**
 * Runs a change to one occurrence of a repeating event in one transaction, for its organizer, with the scope settled:
 * this event when one occurrence (or a changed one) is named, else all; "this and following" from the first is all.
 * "single" for an event that doesn't repeat, which the caller changes as before.
 */
async function changeOccurrence(
  id: string,
  o: { scope?: Scope; at?: string },
  what: string,
  run: (q: Queryable, viewer: Viewer, t: Target, scope: Scope) => Promise<EventFailure | EventUndo | null>,
): Promise<EventResult | "single"> {
  const { data, error } = await tryAsViewer(async (q, viewer): Promise<EventFailure | EventUndo | string | null> => {
    const t = await findOccurrence(q, viewer.firm.id, id, o.at);
    if (t === "single") return "single";
    if (!t) return NOT_FOUND;
    if (t.series.organizerId !== viewer.id) {
      const [c] = (await q.query<Changers>(`select ${CHANGERS} from public.events e where e.id = $1`, [t.series.id])).rows;
      return c ? onlyThey(c) : NOT_FOUND;
    }
    const scope = o.scope ?? (o.at !== undefined || t.exception ? "this" : "all");
    return run(q, viewer, t, scope === "following" && t.first ? "all" : scope);
  });
  if (error) return refused(error, what);
  if (data === "single") return "single";
  if (typeof data === "string") return { ok: false, message: data };
  if (data && "ok" in data) return data;
  refresh();
  return data ? { ok: true, undo: data } : { ok: true };
}

/**
 * A drag or resize of one occurrence. This event: its exception moves (made if need be). All events: the series moves
 * as the occurrence did, its rule following the new day, and Undo moves it back unless occurrences changed on their
 * own were dropped. This and following: the series ends the day before and a new one starts at the new time.
 */
async function moveOccurrence(q: Queryable, viewer: Viewer, t: Target, scope: Scope, when: Times): Promise<EventFailure | EventUndo | null> {
  const firm = viewer.firm.id;
  if (t.series.allDay !== (when.startDate !== null)) return { ok: false, message: EVENT_FAILED };
  if (scope === "this") {
    if (t.exception) {
      await q.query("update public.events set starts_at = $3, ends_at = $4, start_date = $5, end_date = $6 where id = $1 and workspace_id = $2", [
        t.exception.id,
        firm,
        ...timesOf(when),
      ]);
      return { move: { id: t.exception.id, to: toOf(t.exception) } };
    }
    return { drop: await insertException(q, firm, t, when) };
  }
  const fromDay = dayOf(t.original, t.series.timeZone);
  const toDay = dayOf(when, t.series.timeZone);
  // Occurrences deleted on their own stay deleted, moving with the series.
  const shift = daysFrom(fromDay, toDay);
  if (scope === "all") {
    const shifted = moveTimes(shiftSeries(t.s, t.key, toOf(when)))!;
    const rule = ruleText(followDay(t.s.rule, fromDay, toDay));
    const kept = await deletedDays(q, t.series);
    const dropped = await dropChanges(q, t.series.id);
    await q.query(
      "update public.events set starts_at = $3, ends_at = $4, start_date = $5, end_date = $6, recurrence = $7, repeats_until = $8 where id = $1 and workspace_id = $2",
      [t.series.id, firm, ...timesOf(shifted), rule, repeatsUntil({ ...t.series, ...shifted, recurrence: rule })],
    );
    await deleteAgain(q, firm, t.series.id, kept, shift);
    // Moving back moves the deleted ones back too: only a change made on its own is lost for good.
    return dropped > kept.length ? null : { move: { id: t.series.id, to: toOf(t.original), scope: "all", at: when.startsAt ?? when.startDate! } };
  }
  const { before, after } = splitSeries(t.s, t.key);
  const kept = await deletedDays(q, t.series, t.key);
  await dropChanges(q, t.series.id, t.key);
  await setRule(q, firm, t.series, ruleText(before!));
  const made = await insertSplit(q, firm, t, when, ruleText(followDay(after, fromDay, toDay)));
  await deleteAgain(q, firm, made, kept, shift);
  return null;
}

/**
 * The editor's change to one occurrence. This event: its exception takes every field. All events: the series takes
 * them, moving as the occurrence did when its time changed; a new rule, time or date drops the occurrences changed
 * on their own; no rule makes it one event at the occurrence's time. This and following: the series ends the day
 * before and a new one starts there with the change, sharing a count.
 */
async function updateOccurrence(q: Queryable, viewer: Viewer, t: Target, scope: Scope, v: EventInput): Promise<EventFailure | null> {
  const firm = viewer.firm.id;
  const guests = guestsFor(v, viewer);
  const when: Times = { startsAt: v.startsAt, endsAt: v.endsAt, startDate: v.startDate, endDate: v.endDate };
  if (scope !== "all" && !REPEATS.has(v.kind)) return { ok: false, field: "kind", message: ONE_OCCURRENCE_KIND };
  if (scope === "this") {
    const id = t.exception?.id ?? (await insertException(q, firm, t, t.original));
    await q.query(`update public.events set ${EXCEPTION_COLUMNS.map((c, i) => `${c} = $${i + 3}`).join(", ")} where id = $1 and workspace_id = $2`, [
      id,
      firm,
      ...eventValues(v).slice(0, EXCEPTION_COLUMNS.length),
    ]);
    await saveGuests(q, firm, id, guests);
    return null;
  }
  const fromDay = dayOf(t.original, t.series.timeZone);
  const toDay = dayOf(when, v.timeZone);
  const own = ownRule(t, v, fromDay, toDay);
  if (scope === "all") {
    const was = t.exception ?? { ...t.original, timeZone: t.series.timeZone };
    const retimed = v.allDay !== t.series.allDay || v.timeZone !== was.timeZone || !sameTimes(when, was);
    let times: Times = t.series;
    if (v.recurrence === null) times = when;
    else if (retimed) times = moveTimes(shiftSeries(t.s, t.key, toOf(when), v.timeZone))!;
    // The form started from this occurrence (an exception's own fields, when it has them): the series takes only what
    // the person changed, besides its times and rule.
    const values = eventValues({ ...v, startsAt: times.startsAt, endsAt: times.endsAt, startDate: times.startDate, endDate: times.endDate });
    const baseId = t.exception?.id ?? t.series.id;
    const base = (await q.query<{ e: Record<string, unknown> }>("select to_jsonb(e) as e from public.events e where id = $1", [baseId])).rows[0]!.e;
    const baseGuests = (await q.query<{ user_id: string }>("select user_id from public.event_guests where event_id = $1", [baseId])).rows.map((g) => g.user_id);
    const changed = EVENT_COLUMNS.flatMap((c, i) => (!SERIES_TIMES.has(c) && (base[c] ?? null) !== (values[i] ?? null) ? [c] : []));
    const written = EVENT_COLUMNS.flatMap((c, i) => (SERIES_TIMES.has(c) || changed.includes(c) ? [[c, values[i]] as const] : []));
    const newGuests = guests.length !== baseGuests.length || guests.some((g) => !baseGuests.includes(g));
    const kept = retimed && !own && v.recurrence !== null ? await deletedDays(q, t.series) : [];
    if (retimed || v.recurrence !== t.series.recurrence) await dropChanges(q, t.series.id);
    await q.query(`update public.events set ${written.map(([c], i) => `${c} = $${i + 3}`).join(", ")} where id = $1 and workspace_id = $2`, [
      t.series.id,
      firm,
      ...written.map(([, value]) => value),
    ]);
    if (newGuests) await saveGuests(q, firm, t.series.id, guests);
    // The occurrence being edited shows the change too, when it's still changed on its own.
    const fields = written.filter(([c]) => !SERIES_TIMES.has(c));
    if (t.exception && !(retimed || v.recurrence !== t.series.recurrence)) {
      if (fields.length) {
        await q.query(`update public.events set ${fields.map(([c], i) => `${c} = $${i + 3}`).join(", ")} where id = $1 and workspace_id = $2`, [
          t.exception.id,
          firm,
          ...fields.map(([, value]) => value),
        ]);
      }
      if (newGuests) await saveGuests(q, firm, t.exception.id, guests);
    }
    // Who may read a series is who may read each of its occurrences.
    if (changed.some((c) => CONFIDENTIAL.includes(c))) {
      await q.query(
        `update public.events x set visibility = s.visibility, client_id = s.client_id, matter_id = s.matter_id
         from public.events s where s.id = $1 and x.series_id = s.id and x.workspace_id = $2`,
        [t.series.id, firm],
      );
    }
    await deleteAgain(q, firm, t.series.id, kept, daysFrom(fromDay, toDay));
    return null;
  }
  // A rule that only followed the occurrence to a new day shares the series' count from there.
  const { before, after } = splitSeries(t.s, t.key);
  const kept = own ? [] : await deletedDays(q, t.series, t.key);
  await dropChanges(q, t.series.id, t.key);
  await setRule(q, firm, t.series, ruleText(before!));
  const rule = own ? v.recurrence : ruleText(followDay(after, fromDay, toDay));
  const made = await q.query<{ id: string }>(
    `insert into public.events (workspace_id, ${EVENT_COLUMNS.join(", ")}) values ($1, ${EVENT_COLUMNS.map((_, i) => `$${i + 2}`).join(", ")}) returning id`,
    [firm, ...eventValues({ ...v, recurrence: rule })],
  );
  await saveGuests(q, firm, made.rows[0]!.id, guests);
  await deleteAgain(q, firm, made.rows[0]!.id, kept, daysFrom(fromDay, toDay));
  return null;
}

/**
 * Deletes an event: it leaves the calendar and waits in the trash for 30 days. A deadline needs a reason. For a
 * repeating event: this event goes to the trash on its own; this and following ends the series the day before; all
 * events sends the series to the trash with its changed occurrences. Each says how to undo it.
 */
export async function deleteEvent(id: string, reason?: string, options?: { scope?: Scope; at?: string }): Promise<EventResult> {
  if (!EVENT_ID.safeParse(id).success) return { ok: false, message: NOT_FOUND };
  const why = typeof reason === "string" ? reason.trim().slice(0, 500) : "";
  const o = seriesOptions(options);
  if (typeof o === "string") return { ok: false, message: o };
  const repeating = await changeOccurrence(id, o, "delete an event", async (q, viewer, t, scope): Promise<EventUndo | null> => {
    const trash = (eventId: string) => q.query("update public.events set deleted_at = now() where id = $1 and workspace_id = $2 and deleted_at is null", [eventId, viewer.firm.id]);
    if (scope === "this") {
      if (t.exception) {
        await trash(t.exception.id);
        return { restore: t.exception.id };
      }
      const made = await insertException(q, viewer.firm.id, t, t.original);
      await trash(made);
      return { drop: made };
    }
    if (scope === "all") {
      await trash(t.series.id);
      return { restore: t.series.id };
    }
    const dropped = await dropChanges(q, t.series.id, t.key);
    await setRule(q, viewer.firm.id, t.series, ruleText(splitSeries(t.s, t.key).before!));
    return dropped ? null : { rule: { id: t.series.id, recurrence: t.series.recurrence } };
  });
  if (repeating !== "single") return repeating;
  return change(
    id,
    "update public.events set deleted_at = now(), deleted_reason = nullif($3, '') where id = $1 and workspace_id = $2 and deleted_at is null returning id",
    [why],
    "delete an event",
  );
}

/** Brings back an event deleted in the last 30 days. */
export async function restoreEvent(id: string): Promise<EventResult> {
  if (!EVENT_ID.safeParse(id).success) return { ok: false, message: NOT_FOUND };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    // An occurrence deleted on its own, and otherwise as its series has it, comes back as the series' own: its
    // exception goes, so it follows the series again.
    const plain = await q.query(
      `delete from public.events x using public.events s
       where x.id = $1 and x.workspace_id = $2 and x.deleted_at > now() - make_interval(days => $3)
         and s.id = x.series_id and s.deleted_at is null
         and (${COPIED_COLUMNS.map((c) => `x.${c}`).join(", ")}) is not distinct from (${COPIED_COLUMNS.map((c) => `s.${c}`).join(", ")})
         and x.all_day = s.all_day
         and case when x.all_day then x.start_date = x.occurrence::date and x.end_date - x.start_date = s.end_date - s.start_date
                  else x.starts_at = x.occurrence::timestamptz and x.ends_at - x.starts_at = s.ends_at - s.starts_at end
         and array(select g.user_id from public.event_guests g where g.event_id = x.id order by g.user_id)
             = array(select g.user_id from public.event_guests g where g.event_id = s.id order by g.user_id)
       returning x.id`,
      [id, viewer.firm.id, RESTORE_DAYS],
    );
    if (plain.rows.length > 0) return null;
    const r = await q.query(
      `update public.events set deleted_at = null
       where id = $1 and workspace_id = $2 and deleted_at > now() - make_interval(days => $3) returning id`,
      [id, viewer.firm.id, RESTORE_DAYS],
    );
    if (r.rows.length > 0) return null;
    const [gone] = (
      await q.query<Changers & { old: boolean | null }>(
        `select ${CHANGERS}, e.deleted_at <= now() - make_interval(days => $3) as old
         from public.events e where e.id = $1 and e.workspace_id = $2`,
        [id, viewer.firm.id, RESTORE_DAYS],
      )
    ).rows;
    if (!gone) return NOT_FOUND;
    if (!gone.may) return onlyThey(gone);
    if (gone.old) return `This event was deleted more than ${RESTORE_DAYS} days ago, so it can't be restored.`;
    return null;
  });
  if (error) return refused(error, "restore an event");
  if (data) return { ok: false, message: data };
  refresh();
  return { ok: true };
}

const UNDO_FAILED = "Couldn't undo that. Refresh and try again.";

/**
 * Undoes a change to a repeating event as the change said: takes away the occurrence it changed on its own, restores
 * from the trash, puts back the series' rule, moves back, or answers as before. Each is checked as a change would be.
 */
export async function undoEventChange(u: EventUndo): Promise<EventResult> {
  const r = await undoOnce(u);
  // An undo isn't undone in turn.
  return r.ok ? { ok: true } : r;
}

async function undoOnce(u: EventUndo): Promise<EventResult> {
  if (!u || typeof u !== "object") return { ok: false, message: UNDO_FAILED };
  if ("restore" in u) return restoreEvent(u.restore);
  if ("move" in u) {
    const m = u.move;
    if (!m || typeof m !== "object") return { ok: false, message: UNDO_FAILED };
    return moveEvent(m.id, m.to, m.scope || m.at ? { scope: m.scope, at: m.at } : undefined);
  }
  if ("answer" in u) {
    const a = u.answer;
    if (!a || typeof a !== "object" || (a.response !== null && !(ANSWERS as readonly unknown[]).includes(a.response))) return { ok: false, message: UNDO_FAILED };
    const note = typeof a.note === "string" ? a.note : "";
    if (a.at !== undefined) return respond(a.id, a.response ?? "needs_action", note, { scope: "this", at: a.at });
    if (!a.response) return { ok: false, message: UNDO_FAILED };
    return answerAgain(a.id, a.response, note, Array.isArray(a.occurrences) ? a.occurrences : []);
  }
  const id = "drop" in u ? u.drop : "rule" in u && u.rule && typeof u.rule === "object" ? u.rule.id : null;
  if (typeof id !== "string" || !EVENT_ID.safeParse(id).success) return { ok: false, message: UNDO_FAILED };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    if ("drop" in u) {
      // The organizer takes away an occurrence changed on its own (live or in the trash): the series' own comes back.
      const r = await q.query("delete from public.events where id = $1 and workspace_id = $2 and series_id is not null returning id", [id, viewer.firm.id]);
      return r.rows.length > 0;
    }
    // The series itself, even when its first occurrence is in the trash.
    const series = await readLite(q, viewer.firm.id, id);
    if (!series?.recurrence || series.organizerId !== viewer.id || typeof u.rule.recurrence !== "string") return false;
    return setRule(q, viewer.firm.id, series, u.rule.recurrence);
  });
  if (error) return refused(error, "undo a change");
  if (!data) return { ok: false, message: UNDO_FAILED };
  refresh();
  return { ok: true };
}

/** Puts back a guest's answer to a series and their answers to single occurrences, in one go. */
async function answerAgain(id: string, response: GuestResponse, note: string, occurrences: unknown[]): Promise<EventResult> {
  if (!EVENT_ID.safeParse(id).success) return { ok: false, message: NOT_FOUND };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query(
      `update public.event_guests g set response = $3, note = nullif($4, '')
       where g.event_id = $1 and g.workspace_id = $2 and g.user_id = $5
         and exists (select 1 from public.events e where e.id = g.event_id and e.deleted_at is null)
       returning g.event_id`,
      [id, viewer.firm.id, response, note.trim().slice(0, MAX_GUEST_NOTE), viewer.id],
    );
    if (r.rows.length === 0) return NOT_INVITED;
    // The organizer is told once: by the answer to the series, or when that goes back to unanswered (which tells no one)
    // by the first single answer put back. The rest go back quietly.
    let told = response !== "needs_action";
    let quiet = false;
    const hush = async () => {
      if (!told || quiet) return;
      await q.query("select set_config('spector.quiet_answers', 'on', true)");
      quiet = true;
    };
    for (const o of occurrences.slice(0, 500)) {
      if (!o || typeof o !== "object") continue;
      const { at, response: was, note: wasNote } = o as Record<string, unknown>;
      if (typeof at !== "string" || at.length > 24 || !(ANSWERS as readonly unknown[]).includes(was)) continue;
      const t = await findOccurrence(q, viewer.firm.id, id, at);
      if (!t || t === "single") continue;
      const text = typeof wasNote === "string" ? wasNote.trim().slice(0, MAX_GUEST_NOTE) || null : null;
      await hush();
      if (t.exception) {
        await q.query("update public.event_guests set response = $3, note = $4 where event_id = $1 and user_id = $2", [t.exception.id, viewer.id, was, text]);
      } else if (was !== "needs_action") {
        await q.query(
          `insert into public.event_occurrence_answers (event_id, workspace_id, occurrence, user_id, response, note) values ($1, $2, $3, $4, $5, $6)
           on conflict (event_id, user_id, occurrence) do update set response = excluded.response, note = excluded.note`,
          [t.series.id, viewer.firm.id, t.key, viewer.id, was, text],
        );
      }
      if (was !== "needs_action") told = true;
    }
    return null;
  });
  if (error) {
    console.error("[spector] Couldn't put back an answer", error);
    return { ok: false, message: UNDO_FAILED };
  }
  if (data) return { ok: false, message: data };
  refresh();
  return { ok: true };
}

/** Who may change an event, by name, and whether the person asking is one of them: its organizer, and a deadline's attorneys. */
interface Changers {
  kind: string;
  may: boolean;
  names: string[];
}
const CHANGERS = `e.kind::text as kind,
  coalesce(e.organizer_id = auth.uid() or (e.kind = 'deadline' and auth.uid() in (e.responsible_id, e.backup_id)), false) as may,
  array(select coalesce(nullif(p.display_name, ''), p.email, 'its organizer')
        from unnest(array[e.organizer_id] || case when e.kind = 'deadline' then array[e.responsible_id, e.backup_id] else '{}'::uuid[] end)
          with ordinality as u (who, n)
        join public.profiles p on p.id = u.who
        group by p.id, p.display_name, p.email order by min(u.n)) as names`;

/** "Only Dana Okafor can change this event." "Only Dana Okafor or Sam Reyes can change this deadline." */
function onlyThey(c: Changers): string {
  const names = c.names.length ? c.names : ["its organizer"];
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
  return `Only ${list} can change this ${c.kind === "deadline" ? "deadline" : "event"}.`;
}

/**
 * Runs one update of a live event ($1 its id, $2 the firm, then `params`), then `after` in the same transaction. When
 * no row changes, says why: someone else may change it, or there's no such event (of that kind) the person can read.
 */
async function change(
  id: string,
  sql: string,
  params: unknown[],
  what: string,
  {
    check,
    after,
    only,
  }: {
    /** Runs before the update: a refusal it gives is the answer, and nothing changes. */
    check?: (q: Queryable, viewer: Viewer) => Promise<EventFailure | null>;
    /** Runs after the update, with the deadline's trigger as it was. */
    after?: (q: Queryable, viewer: Viewer, before: TriggerOf | null) => Promise<void>;
    /** The kind the update is for: any other is "can't be found". */
    only?: "deadline";
  } = {},
): Promise<EventResult> {
  const { data, error } = await tryAsViewer(async (q, viewer): Promise<EventFailure | string | null> => {
    const refusal = await check?.(q, viewer);
    if (refusal) return refusal;
    const before = after ? await triggerOf(q, viewer.firm.id, id) : null;
    const r = await q.query(sql, [id, viewer.firm.id, ...params]);
    if (r.rows.length > 0) {
      await after?.(q, viewer, before);
      return null;
    }
    const [live] = (
      await q.query<Changers>(`select ${CHANGERS} from public.events e where e.id = $1 and e.workspace_id = $2 and e.deleted_at is null`, [id, viewer.firm.id])
    ).rows;
    if (!live || (only && live.kind !== only)) return only === "deadline" ? DEADLINE_NOT_FOUND : NOT_FOUND;
    return live.may ? EVENT_FAILED : onlyThey(live);
  });
  if (error) return refused(error, what);
  if (typeof data === "string") return { ok: false, message: data };
  if (data) return data;
  refresh();
  return { ok: true };
}

/** A refusal from the database, in the person's words. */
function refused(error: DbError, what: string): EventFailure {
  const looks = viewOnlyWords(error);
  if (looks) return { ok: false, message: looks };
  // A guest outside the firm, or one who can't open the event's matter or client: the Guests field says so.
  if (error.code === "23503" && error.constraint === "event_guests_user_id_fkey") return { ok: false, field: "guestIds", message: OUTSIDE_FIRM };
  if (error.code === "23503" && error.constraint === "event_guests_matter") {
    return { ok: false, field: "guestIds", message: "A guest can't open this event's matter or client, so they can't be invited." };
  }
  // An unreadable or missing matter or client: the form says so by that field.
  if (error.code === "23503") {
    return error.constraint?.includes("client")
      ? { ok: false, field: "clientId", message: "That client can't be found." }
      : { ok: false, field: "matterId", message: "That matter can't be found." };
  }
  // Two changes to one occurrence at once: the second finds the first's exception already standing for it.
  if (error.code === "23505" && error.constraint === "events_series_occurrence_key") return { ok: false, message: JUST_CHANGED };
  if (error.code === "23514" && error.constraint === "events_private_deadline") return { ok: false, field: "visibility", message: PRIVATE_DEADLINE };
  if (error.code === "23514" && !error.constraint) return { ok: false, message: error.message };
  console.error(`[spector] Couldn't ${what}`, error);
  return { ok: false, message: EVENT_FAILED };
}
