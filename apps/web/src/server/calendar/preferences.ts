import "server-only";
import { cache } from "react";
import { calendarPrefs, type CalendarPrefs, type CalendarPrefsRow } from "@spector/core";
import type { Queryable } from "@spector/db";
import { asViewer, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";

/*
 * M2 Calendar, slice 5c: the person's calendar preferences, their own row read through row-level security
 * (calendar_preferences_own), on top of the firm's time zone.
 */

export async function calendarPrefsOn(q: Queryable, viewer: Viewer): Promise<CalendarPrefs> {
  const [row] = await rows<CalendarPrefsRow>(
    q,
    "select week_start, clock, time_zone, second_time_zone from public.calendar_preferences where workspace_id = $1 and user_id = auth.uid()",
    [viewer.firm.id],
  );
  return calendarPrefs(row, viewer.firm.timezone);
}

/** Read once a request: the page's frame and the week it streams in draw on the same week start and zone. */
export const calendarPreferences = cache((): Promise<CalendarPrefs> => asViewer((q, viewer) => calendarPrefsOn(q, viewer)));
