/*
 * The week on screen: its dates, the instants it covers in the firm's time zone, its heading, and where
 * the current time line sits. Dates are YYYY-MM-DD; arithmetic on them is done in UTC, where every day
 * has 24 hours.
 */
import { zonedParts, zonedTime } from "../crm/time";

export type WeekStart = 0 | 1;

const DAY = 24 * 60 * 60 * 1000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const utc = (date: string) => {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day);
};
const ymd = (at: number) => new Date(at).toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  return ymd(utc(date) + days * DAY);
}

/** The seven dates of the week `date` falls in, starting on Sunday (0) or Monday (1). */
export function weekDays(date: string, weekStart: WeekStart): string[] {
  const weekday = new Date(utc(date)).getUTCDay();
  const first = addDays(date, -((weekday - weekStart + 7) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(first, i));
}

export function shiftWeek(date: string, by: number): string {
  return addDays(date, 7 * by);
}

/** The instants the days cover in a time zone: midnight starting the first, to midnight after the last. */
export function rangeFor(days: string[], timeZone: string): { from: string; to: string } {
  return { from: zonedTime(days[0]!, "00:00", timeZone), to: zonedTime(addDays(days.at(-1)!, 1), "00:00", timeZone) };
}

/** "December 6 – 12, 2026", "November 29 – December 5, 2026" or "December 27, 2026 – January 2, 2027". */
export function weekLabel(days: string[]): string {
  const [y1, m1, d1] = days[0]!.split("-").map(Number) as [number, number, number];
  const [y2, m2, d2] = days.at(-1)!.split("-").map(Number) as [number, number, number];
  if (y1 !== y2) return `${MONTHS[m1 - 1]} ${d1}, ${y1} – ${MONTHS[m2 - 1]} ${d2}, ${y2}`;
  if (m1 !== m2) return `${MONTHS[m1 - 1]} ${d1} – ${MONTHS[m2 - 1]} ${d2}, ${y1}`;
  return `${MONTHS[m1 - 1]} ${d1} – ${d2}, ${y1}`;
}

/** Minutes since midnight on the firm's clocks. */
export function wallMinutes(at: Date, timeZone: string): number {
  const [hour, minute] = zonedParts(at, timeZone).time.split(":").map(Number) as [number, number];
  return hour * 60 + minute;
}

/** Where the current time line sits: which of the days, and how many minutes into it. Null outside them. */
export function nowLine(now: Date, days: string[], timeZone: string): { index: number; minutes: number } | null {
  const index = days.indexOf(zonedParts(now, timeZone).date);
  return index < 0 ? null : { index, minutes: wallMinutes(now, timeZone) };
}

export function snapMinutes(minutes: number, step = 15): number {
  return Math.round(minutes / step) * step;
}
