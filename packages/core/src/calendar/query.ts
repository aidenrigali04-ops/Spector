/*
 * The calendar's URL: which view and which date, and an event whose card opens with the view (a deadline's
 * reminder links to one). A hand-edited URL never breaks the page; anything it can't read falls back to the view
 * the calendar opens on, today, with no card open.
 */
import { lastDay, VIEW, type CalendarView } from "./views";

export interface CalendarQuery {
  view: CalendarView;
  /** YYYY-MM-DD: a day in the range on screen. */
  date: string;
}

/** Whether text is a real date written YYYY-MM-DD: 2026-02-30 isn't. */
export function isCalendarDate(text: unknown): text is string {
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [year, month, day] = text.split("-").map(Number) as [number, number, number];
  const at = new Date(Date.UTC(year, month - 1, day));
  return at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === day;
}

/** What the address asks for. `home` is the view the calendar opens on: the week, or a phone's Schedule. */
export function parseCalendarQuery(params: Record<string, string | string[] | undefined>, today: string, home: CalendarView = "week"): CalendarQuery {
  const view = typeof params.view === "string" && Object.hasOwn(VIEW, params.view) ? (params.view as CalendarView) : home;
  // A date past the last the calendar opens on (December 9999) opens on that last day, not on a broken page.
  return { view, date: isCalendarDate(params.date) ? lastDay(params.date) : today };
}

/** The address of a view on a date, naming only what differs from today on the view the calendar opens on. */
export function calendarHref({ view, date }: CalendarQuery, { today, home }: { today: string; home: CalendarView }): string {
  const params = [...(view === home ? [] : [`view=${view}`]), ...(date === today ? [] : [`date=${date}`])];
  return params.length ? `/calendar?${params.join("&")}` : "/calendar";
}

/** The page that prints a view. It always names the date, so the paper is the days that were on screen. */
export function printHref({ view, date }: CalendarQuery): string {
  return `/calendar/print?view=${view}&date=${date}`;
}

const EVENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The event whose card opens with the week (`?event=`), or null when the address names none. */
export function openEventOf(params: Record<string, string | string[] | undefined>): string | null {
  return typeof params.event === "string" && EVENT_ID.test(params.event) ? params.event.toLowerCase() : null;
}

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * The occurrence of a repeating event the address names (`?at=`): its original start, an instant as the database
 * keys a timed one or a date for an all-day one; null when there's none to read.
 */
export function openOccurrenceOf(params: Record<string, string | string[] | undefined>): string | null {
  const at = params.at;
  if (typeof at !== "string") return null;
  return isCalendarDate(at) || (INSTANT.test(at) && !Number.isNaN(Date.parse(at))) ? at : null;
}
