/*
 * The calendars a person can show: their own, Deadlines and Tasks; each colleague's; and any matter's they add.
 * Each is a lens on the firm's events, with a colour from the calendar palette.
 */

import type { WeekStart } from "./week";

/** Weeks start on Sunday, as a US firm's calendar does; a setting comes with each person's preferences. */
export const CALENDAR_WEEK_START: WeekStart = 0;

export const CALENDAR_COLORS = ["blue", "teal", "green", "amber", "red", "pink", "violet", "slate"] as const;
export type CalendarColor = (typeof CALENDAR_COLORS)[number];

export type CalendarId = "me" | "deadlines" | "tasks" | `member:${string}` | `matter:${string}`;
export type CalendarGroup = "mine" | "firm" | "matters";

/** As the database checks calendar_list.calendar. */
const ID = /^(me|deadlines|tasks|(member|matter):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function isCalendarId(value: unknown): value is CalendarId {
  return typeof value === "string" && ID.test(value);
}

export function isCalendarColor(value: unknown): value is CalendarColor {
  return typeof value === "string" && (CALENDAR_COLORS as readonly string[]).includes(value);
}

export function calendarGroup(id: CalendarId): CalendarGroup {
  if (id.startsWith("member:")) return "firm";
  if (id.startsWith("matter:")) return "matters";
  return "mine";
}

/** Colleagues' calendars start hidden; everything else starts shown. */
export function defaultShown(id: CalendarId): boolean {
  return calendarGroup(id) !== "firm";
}

const COLLEAGUES: CalendarColor[] = ["teal", "green", "amber", "pink", "violet"];
const MATTERS: CalendarColor[] = ["violet", "pink", "amber", "green", "teal"];

/** A calendar's colour until someone picks one: `index` is its place in its group. */
export function defaultCalendarColor(id: CalendarId, index: number): CalendarColor {
  if (id === "me") return "blue";
  if (id === "deadlines") return "red";
  if (id === "tasks") return "slate";
  const turns = id.startsWith("member:") ? COLLEAGUES : MATTERS;
  return turns[index % turns.length]!;
}
