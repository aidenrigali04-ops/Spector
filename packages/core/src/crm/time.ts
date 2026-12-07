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
