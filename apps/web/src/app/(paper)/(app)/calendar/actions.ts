"use server";

import { defaultShown, isCalendarColor, isCalendarId, type CalendarColor, type CalendarId } from "@spector/core";
import { refresh } from "next/cache";
import { z } from "zod";
import { listCalendars } from "@/server/calendar/week";
import type { Queryable } from "@spector/db";
import { tryAsViewer } from "@/server/sql";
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
