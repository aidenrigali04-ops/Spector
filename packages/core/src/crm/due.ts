import { zonedParts, zonedTime } from "./time";

/*
 * When a task is due, on the firm's clocks, as HubSpot's task form offers it: Today, Tomorrow, In 3
 * business days (the default), Next week, a custom date, or none. Every choice is a moment in the
 * firm's time zone, whatever the browser's, so "Tomorrow, 9:00 AM" is New York's tomorrow for a New
 * York firm even when the lawyer is in Los Angeles.
 */

export type DueKey = "today" | "tomorrow" | "in_3_business_days" | "next_week" | "custom" | "none";

export interface DueChoice {
  key: DueKey;
  label: string;
  /** The moment it names, or null for Custom date (the fields say) and No due date. */
  at: string | null;
}

/** What a new task's Due starts at, as in HubSpot. */
export const DEFAULT_DUE: DueKey = "in_3_business_days";

export type Reminder = "none" | "at_due" | "hour_before" | "day_before";

export const REMINDERS: { value: Reminder; label: string }[] = [
  { value: "none", label: "None" },
  { value: "at_due", label: "At the due time" },
  { value: "hour_before", label: "1 hour before" },
  { value: "day_before", label: "1 day before" },
];

export type DueGroup = "overdue" | "today" | "tomorrow" | "this_week" | "later" | "none";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A calendar date ("2026-12-07") moved by whole days. */
function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** 0 for Sunday to 6 for Saturday, for a calendar date. */
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

const daysFrom = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY);

export function dueChoices(now: Date, timeZone: string): DueChoice[] {
  const today = zonedParts(now, timeZone).date;
  const at = (date: string, time: string) => zonedTime(date, time, timeZone);
  const fivePm = at(today, "17:00");
  let business = today;
  for (let counted = 0; counted < 3; ) {
    business = addDays(business, 1);
    if (weekday(business) % 6 !== 0) counted++;
  }
  // Monday of next week; from a Sunday, that's tomorrow.
  const toMonday = (8 - weekday(today)) % 7 || 7;
  return [
    // Once 5:00 PM has passed, Today means by the end of the day rather than overdue at once.
    { key: "today", label: "Today", at: Date.parse(fivePm) > now.getTime() ? fivePm : at(today, "23:59") },
    { key: "tomorrow", label: "Tomorrow", at: at(addDays(today, 1), "09:00") },
    { key: "in_3_business_days", label: "In 3 business days", at: at(business, "09:00") },
    { key: "next_week", label: "Next week", at: at(addDays(today, toMonday), "09:00") },
    { key: "custom", label: "Custom date", at: null },
    { key: "none", label: "No due date", at: null },
  ];
}

/** When to remind, counted back from the due time; a day before is the same time on the firm's clocks. */
export function reminderAt(dueAt: string, reminder: Reminder, timeZone: string): string | null {
  const due = Date.parse(dueAt);
  switch (reminder) {
    case "none":
      return null;
    case "at_due":
      return new Date(due).toISOString();
    case "hour_before":
      return new Date(due - HOUR).toISOString();
    case "day_before": {
      const { date, time } = zonedParts(new Date(due), timeZone);
      return zonedTime(addDays(date, -1), time, timeZone);
    }
  }
}

/** The reminder a task was saved with, read back from its two times; anything else reads as None. */
export function reminderFor(dueAt: string | null, remindAt: string | null, timeZone: string): Reminder {
  if (!dueAt || !remindAt) return "none";
  const remind = Date.parse(remindAt);
  for (const choice of ["at_due", "hour_before", "day_before"] as const) {
    if (Date.parse(reminderAt(dueAt, choice, timeZone)!) === remind) return choice;
  }
  return "none";
}

/** Where a task sits in My tasks. Overdue once its time has passed; weeks start on Monday. */
export function dueGroup(dueAt: string | null, now: Date, timeZone: string): DueGroup {
  if (!dueAt) return "none";
  if (Date.parse(dueAt) < now.getTime()) return "overdue";
  const today = zonedParts(now, timeZone).date;
  const days = daysFrom(today, zonedParts(new Date(dueAt), timeZone).date);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return days <= (7 - weekday(today)) % 7 ? "this_week" : "later";
}

function parts(at: Date, timeZone: string, options: Intl.DateTimeFormatOptions): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-US", { ...options, timeZone }).formatToParts(at)) out[p.type] = p.value;
  return out;
}

const clock = (p: Record<string, string>) => `${p.hour}:${p.minute} ${p.dayPeriod}`;

/** A due choice's moment, as its menu shows it: "Wed, Dec 9, 9:00 AM". */
export function dueWhen(at: string, timeZone: string): string {
  const p = parts(new Date(at), timeZone, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${p.weekday}, ${p.month} ${p.day}, ${clock(p)}`;
}

/** When a task is due, as short as its My tasks group allows: "5:00 PM" (today or tomorrow), "Thu, 9:00 AM", "Dec 21". */
export function dueShort(dueAt: string, now: Date, timeZone: string): string {
  const at = new Date(dueAt);
  const p = parts(at, timeZone, { weekday: "short", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const today = zonedParts(now, timeZone).date;
  const days = daysFrom(today, zonedParts(at, timeZone).date);
  // Today's and Tomorrow's groups already say the day.
  if (days === 0 || days === 1) return clock(p);
  if (days === -1) return "Yesterday";
  if (days > 1 && days <= (7 - weekday(today)) % 7) return `${p.weekday}, ${clock(p)}`;
  return p.year === zonedParts(now, timeZone).date.slice(0, 4) ? `${p.month} ${p.day}` : `${p.month} ${p.day}, ${p.year}`;
}
