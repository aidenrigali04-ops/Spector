"use client";

import { calendarHref, isCalendarDate, VIEW, viewDays, type CalendarView, type WeekStart } from "@spector/core";
import { usePersistentState } from "@/lib/use-persistent-state";

/*
 * Where the calendar was last in this tab, so the editor (its own page) goes back to the view and the days it was
 * opened from. The calendar itself always opens on its own view; this only serves the way back.
 */

/** The last view as it's kept: the view the calendar opens on, the view and the date, or "" for none yet. */
export const lastView = (home: CalendarView, view: CalendarView, date: string) => `${home}:${view}:${date}`;

export function useLastView(viewerId: string) {
  return usePersistentState(`spector:calendar:view:${viewerId}`, "", { session: true });
}

const isView = (text: string | undefined): text is CalendarView => text !== undefined && Object.hasOwn(VIEW, text);

/** The calendar as it was last, or as it opens when it hasn't been yet. */
export function lastHref(last: string, today: string): string {
  const [home, view, date] = last.split(":");
  return isView(home) && isView(view) && isCalendarDate(date) ? calendarHref({ view, date }, { today, home }) : "/calendar";
}

/**
 * The calendar with `day` on screen, in the last view: on the days it showed when they hold it, else on the day. A
 * year marks deadlines alone, so anything else made or changed from there goes back to the month, on its day.
 */
export function returnHref(last: string, day: string, kind: "deadline" | "event" = "event", weekStart: WeekStart = 0): string {
  const [home, kept, date] = last.split(":");
  if (!isView(home) || !isView(kept) || !isCalendarDate(date)) return `/calendar?date=${day}`;
  const view: CalendarView = kept === "year" && kind !== "deadline" ? "month" : kept;
  if (view !== kept) return calendarHref({ view, date: day }, { today: "", home });
  const shown = viewDays(view, date, weekStart).includes(day);
  // The date is always named: the editor doesn't know the firm's today.
  return calendarHref({ view, date: shown ? date : day }, { today: "", home });
}
