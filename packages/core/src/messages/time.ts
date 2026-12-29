import { calendarDaysBetween, dayAndYear } from "../crm/time";

function parts(at: Date, timeZone: string, options: Intl.DateTimeFormatOptions): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-US", { timeZone, ...options }).formatToParts(at)) out[p.type] = p.value;
  return out;
}

const ordinal = (n: number) => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};

/** "4:10 PM", in the firm's time zone. */
export function messageTime(at: string | Date, timeZone: string): string {
  const p = parts(new Date(at), timeZone, { hour: "numeric", minute: "2-digit", hour12: true });
  return `${p.hour}:${p.minute} ${p.dayPeriod}`;
}

/** "Monday, December 7th", with the year when it isn't this year. */
export function messageDay(at: string | Date, now: Date, timeZone: string): string {
  const p = parts(new Date(at), timeZone, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const year = parts(now, timeZone, { year: "numeric" }).year;
  const day = `${p.weekday}, ${p.month} ${ordinal(Number(p.day))}`;
  return p.year === year ? day : `${day}, ${p.year}`;
}

/** "Today", "Yesterday" or the day, for a date divider. */
export function dividerLabel(at: string | Date, now: Date, timeZone: string): string {
  const days = calendarDaysBetween(new Date(at), now, timeZone);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return messageDay(at, now, timeZone);
}

/** Since when something is new: "4:10 PM" today, "yesterday at 4:10 PM", "Monday, December 7th at 4:10 PM". */
export function sinceWhen(at: string | Date, now: Date, timeZone: string): string {
  const day = dividerLabel(at, now, timeZone);
  const time = messageTime(at, timeZone);
  return day === "Today" ? time : `${day === "Yesterday" ? "yesterday" : day} at ${time}`;
}

/** A message's time in a list, short: "4:10 PM" today, "Yesterday", "Dec 4", "Dec 4, 2025". */
export function listTime(at: string | Date, now: Date, timeZone: string): string {
  const days = calendarDaysBetween(new Date(at), now, timeZone);
  if (days <= 0) return messageTime(at, timeZone);
  if (days === 1) return "Yesterday";
  const then = dayAndYear(new Date(at), timeZone);
  return then.year === dayAndYear(now, timeZone).year ? then.day : `${then.day}, ${then.year}`;
}

/** "Monday, December 7th at 4:10:23 PM", for the tooltip on a message's time. */
export function messageFullTime(at: string | Date, now: Date, timeZone: string): string {
  const p = parts(new Date(at), timeZone, { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
  return `${messageDay(at, now, timeZone)} at ${p.hour}:${p.minute}:${p.second} ${p.dayPeriod}`;
}

/** "Mon, Dec 28, 2:14 PM", with the year when it isn't this year: when a message Spector read was said. */
export function saidAt(at: string | Date, now: Date, timeZone: string): string {
  const p = parts(new Date(at), timeZone, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const year = parts(now, timeZone, { year: "numeric" }).year;
  return `${p.weekday}, ${p.month} ${p.day}${p.year === year ? "" : `, ${p.year}`}, ${messageTime(at, timeZone)}`;
}

/** The firm's calendar day of an instant, as YYYY-MM-DD. */
export function dayKey(at: string | Date, timeZone: string): string {
  const p = parts(new Date(at), timeZone, { year: "numeric", month: "2-digit", day: "2-digit" });
  return `${p.year}-${p.month}-${p.day}`;
}
