/*
 * M2 Calendar, slice 5c: a member's calendar preferences, as Google Calendar's: the day a week starts on, a 12 or
 * 24 hour clock, their own time zone (the firm's until they pick one) and a second zone down the gutter.
 */
import { zonedParts, zonedTime } from "../crm/time";
import { clockLabel, type Clock } from "./format";
import type { WeekStart } from "./week";

export interface CalendarPrefs {
  weekStart: WeekStart;
  clock: Clock;
  /** The zone the calendar draws in: the member's own, or the firm's. */
  timeZone: string;
  /** The member's own pick, or null when the calendar follows the firm. */
  ownTimeZone: string | null;
  /** The firm's zone, which the calendar follows until the member picks their own. */
  firmTimeZone: string;
  secondTimeZone: string | null;
}

export interface CalendarPrefsRow {
  week_start: number;
  clock: string;
  time_zone: string | null;
  second_time_zone: string | null;
}

/** A member's preferences from their row (none yet: the defaults), on top of the firm's zone. */
export function calendarPrefs(row: CalendarPrefsRow | null | undefined, firmTimeZone: string): CalendarPrefs {
  const own = row?.time_zone ?? null;
  const second = row?.second_time_zone ?? null;
  const timeZone = own ?? firmTimeZone;
  return {
    weekStart: row?.week_start === 1 ? 1 : 0,
    clock: row?.clock === "24" ? "24" : "12",
    timeZone,
    ownTimeZone: own,
    firmTimeZone,
    // A second zone that is the first adds nothing.
    secondTimeZone: second && second !== timeZone ? second : null,
  };
}

/**
 * The second zone's reading of an hour line in the first zone's gutter, on a day: "6 AM" beside New York's 9 AM
 * for Los Angeles. A line the clocks skip on a change day reads as the hour after it.
 */
export function secondZoneHour(day: string, minutes: number, from: string, to: string, hours: Clock = "12"): string {
  const hh = String(Math.floor(minutes / 60) % 24).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  const at = new Date(zonedTime(day, `${hh}:${mm}`, from));
  const [h, m] = zonedParts(at, to).time.split(":").map(Number) as [number, number];
  return clockLabel(h * 60 + m, hours);
}

export type CalendarPrefsField = "weekStart" | "clock" | "timeZone" | "secondTimeZone";

/** What the settings dialog saves: null zones follow the firm (the first) or show none (the second). */
export interface CalendarPrefsInput {
  weekStart: WeekStart;
  clock: Clock;
  timeZone: string | null;
  secondTimeZone: string | null;
}

/** A zone the browser and the server both know, written as calendar_preferences checks it. */
function knownZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !/^[A-Za-z]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The settings dialog's fields, checked the way calendar_preferences checks them. */
export function parseCalendarPrefs(
  raw: unknown,
): { ok: true; value: CalendarPrefsInput } | { ok: false; field: CalendarPrefsField; message: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (r.weekStart !== 0 && r.weekStart !== 1) return { ok: false, field: "weekStart", message: "Choose Sunday or Monday" };
  if (r.clock !== "12" && r.clock !== "24") return { ok: false, field: "clock", message: "Choose a time format" };
  const zone = r.timeZone ?? null;
  if (zone !== null && !knownZone(zone)) return { ok: false, field: "timeZone", message: "Choose a time zone" };
  const second = r.secondTimeZone ?? null;
  if (second !== null && !knownZone(second)) return { ok: false, field: "secondTimeZone", message: "Choose a time zone" };
  return { ok: true, value: { weekStart: r.weekStart, clock: r.clock, timeZone: zone, secondTimeZone: second } };
}
