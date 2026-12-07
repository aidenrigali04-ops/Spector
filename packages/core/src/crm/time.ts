/*
 * Times on the clients index, in the firm's time zone: short and relative in the table
 * ("2 hours ago", "Yesterday", "Dec 4"), exact on hover ("Dec 4, 2026, 11:30 PM").
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Dates this close keep their day even across New Year: on Jan 4, Dec 30 is "Dec 30", not "Dec 2026". */
const RECENT_DAYS = 180;

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;

function parts(at: Date, timeZone: string, options: Intl.DateTimeFormatOptions): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-US", { ...options, timeZone }).formatToParts(at)) out[p.type] = p.value;
  return out;
}

/** The calendar day of an instant in a time zone, as a day count, so days can be subtracted. */
function dayNumber(at: Date, timeZone: string): number {
  const p = parts(at, timeZone, { year: "numeric", month: "numeric", day: "numeric" });
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)) / (24 * HOUR);
}

/** The wall-clock reading of an instant in a time zone, as if that reading were UTC. */
function wallClock(at: Date, timeZone: string): number {
  const p = parts(at, timeZone, { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" });
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
}

/**
 * Midnight in a time zone, `days` calendar days before the day `now` falls on there: on
 * December 7 in New York, 7 days back is midnight starting November 30, daylight time or not.
 */
export function startOfDayBefore(now: Date, days: number, timeZone: string): Date {
  const p = parts(now, timeZone, { year: "numeric", month: "numeric", day: "numeric" });
  const midnightUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) - days);
  // Shift by the zone's offset at that moment, then once more in case the offset changes in between.
  let at = midnightUtc - (wallClock(new Date(midnightUtc), timeZone) - midnightUtc);
  at = midnightUtc - (wallClock(new Date(at), timeZone) - at);
  return new Date(at);
}

/**
 * The moment a date and time read on the firm's clocks name: "2026-12-07" and "14:30" in New York is
 * 7:30 PM UTC. A time the clocks skip (2:30 AM as summer time starts) moves forward by the gap, and a
 * time they repeat (1:30 AM as it ends) is the first of the two, as Temporal's "compatible" reads them.
 */
export function zonedTime(date: string, time: string, timeZone: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const offsetAt = (at: number) => wallClock(new Date(at), timeZone) - at;
  const before = offsetAt(wall);
  const first = wall - before;
  const after = offsetAt(first);
  if (after === before) return new Date(first).toISOString();
  const second = wall - after;
  // The second guess reads back as the same wall time unless the time falls in the gap.
  return new Date(offsetAt(second) === after ? second : first).toISOString();
}

/** The date and time a moment shows on the firm's clocks, as a form's date and time fields hold them. */
export function zonedParts(at: Date, timeZone: string): { date: string; time: string } {
  const p = parts(at, timeZone, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export function relativeTime(at: Date, now: Date, timeZone: string): string {
  const ago = now.getTime() - at.getTime();
  if (Math.abs(ago) < MINUTE) return "Just now";
  if (ago > 0 && ago < HOUR) return plural(Math.floor(ago / MINUTE), "minute");

  const days = dayNumber(now, timeZone) - dayNumber(at, timeZone);
  if (ago > 0 && days === 0) return plural(Math.floor(ago / HOUR), "hour");
  if (ago > 0 && days === 1) return "Yesterday";

  const p = parts(at, timeZone, { year: "numeric", month: "short", day: "numeric" });
  const thisYear = parts(now, timeZone, { year: "numeric" }).year;
  return p.year === thisYear || Math.abs(days) < RECENT_DAYS ? `${p.month} ${p.day}` : `${p.month} ${p.year}`;
}

export function exactTime(at: Date, timeZone: string): string {
  const p = parts(at, timeZone, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${p.month} ${p.day}, ${p.year}, ${p.hour}:${p.minute} ${p.dayPeriod}`;
}

/** The day alone, in the firm's time zone: "Mar 15, 2021". */
export function calendarDate(at: Date, timeZone: string): string {
  const p = parts(at, timeZone, { year: "numeric", month: "short", day: "numeric" });
  return `${p.month} ${p.day}, ${p.year}`;
}

/**
 * "Dec 5" this year and "Mar 7, 2027" in any other, in the firm's time zone: for a date that is a
 * deadline, where the year is never left to be guessed.
 */
export function yearDate(at: Date, now: Date, timeZone: string): string {
  const p = parts(at, timeZone, { year: "numeric", month: "short", day: "numeric" });
  return p.year === parts(now, timeZone, { year: "numeric" }).year ? `${p.month} ${p.day}` : `${p.month} ${p.day}, ${p.year}`;
}

/** "Mar 15" this year or within RECENT_DAYS of now; "Mar 15, 2028" otherwise. */
function shortDay(at: Date, now: Date, timeZone: string): string {
  const p = parts(at, timeZone, { year: "numeric", month: "short", day: "numeric" });
  const near = p.year === parts(now, timeZone, { year: "numeric" }).year || Math.abs(dayNumber(now, timeZone) - dayNumber(at, timeZone)) < RECENT_DAYS;
  return near ? `${p.month} ${p.day}` : `${p.month} ${p.day}, ${p.year}`;
}

/** A month as a timeline heading, in the firm's time zone: "December 2026". */
export function monthHeading(at: Date, timeZone: string): string {
  const p = parts(at, timeZone, { year: "numeric", month: "long" });
  return `${p.month} ${p.year}`;
}

/**
 * When a task is due, in words ("Due tomorrow", "Overdue, due Dec 4"). A task is overdue once its
 * time has passed, as the index's Needs attention counts it; days are the firm's.
 */
export function dueLabel(due: Date, now: Date, timeZone: string): { text: string; overdue: boolean } {
  const overdue = due.getTime() < now.getTime();
  const days = dayNumber(due, timeZone) - dayNumber(now, timeZone);
  const day = days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : shortDay(due, now, timeZone);
  return { text: overdue ? `Overdue, due ${day}` : `Due ${day}`, overdue };
}

/** How many of the firm's calendar days lie between two instants: 1 when `at` was yesterday there. */
export function calendarDaysBetween(at: Date, now: Date, timeZone: string): number {
  return dayNumber(now, timeZone) - dayNumber(at, timeZone);
}

/** "Dec 4", and its year in the firm's time zone. */
export function dayAndYear(at: Date, timeZone: string): { day: string; year: string } {
  const p = parts(at, timeZone, { year: "numeric", month: "short", day: "numeric" });
  return { day: `${p.month} ${p.day}`, year: p.year! };
}
