import { calendarDaysBetween, dayAndYear } from "./time";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;

/**
 * When a property was changed, to finish a sentence: "Marcus Ortiz changed Status 3 minutes ago",
 * "… yesterday", "… on Dec 4", "… on Dec 4, 2025". Days are the firm's; a clock a little ahead
 * reads as a moment ago.
 */
export function changedAgo(at: Date, now: Date, timeZone: string): string {
  const ago = now.getTime() - at.getTime();
  if (ago < MINUTE) return "a moment ago";
  if (ago < HOUR) return plural(Math.floor(ago / MINUTE), "minute");
  const days = calendarDaysBetween(at, now, timeZone);
  if (days === 0) return plural(Math.floor(ago / HOUR), "hour");
  if (days === 1) return "yesterday";
  const then = dayAndYear(at, timeZone);
  return then.year === dayAndYear(now, timeZone).year ? `on ${then.day}` : `on ${then.day}, ${then.year}`;
}
