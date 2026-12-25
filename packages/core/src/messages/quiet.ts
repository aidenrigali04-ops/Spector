import { zonedParts, zonedTime } from "../crm/time";
import { whenDue } from "./reminders";
import { scheduleChoices, type ScheduleChoice } from "./schedule";

/** The hours someone is notified in, on the firm's clocks ("08:00" to "18:00"). Outside them it's quiet. */
export interface QuietHours {
  days: "every" | "weekdays";
  from: string;
  /** At or before `from`: on the next day. */
  to: string;
}

const MINUTE = 60_000;

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 24 * 60 * MINUTE).toISOString().slice(0, 10);
const weekend = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() % 6 === 0;

/** What someone has set for their notifications. */
export interface Quiet {
  /** Paused until then. */
  until: string | null;
  /** They said they're here in quiet hours, so those don't count until then. */
  awake: string | null;
  hours: QuietHours | null;
}

/**
 * When notifications that are paused now come back: a pause for a time, hours that are quiet, or one running on into
 * the other. Null while they're on. For someone turning theirs on in quiet hours, `awake` is this without a pause.
 */
export function pausedUntil({ until, awake, hours }: Quiet, now: Date, timeZone: string): string | null {
  const from = Math.max(now.getTime(), until ? Date.parse(until) : 0);
  const back = hours && !(awake && Date.parse(awake) > from) ? nextOn(from, hours, timeZone) : from;
  return back > now.getTime() ? new Date(back).toISOString() : null;
}

/** The first moment at or after `at` that someone is notified in. */
function nextOn(at: number, { days, from, to }: QuietHours, timeZone: string): number {
  // The day before's hours can still be running, and a weekend is at most two days without any.
  const today = zonedParts(new Date(at), timeZone).date;
  for (let i = -1; i <= 4; i++) {
    const day = addDays(today, i);
    if (days === "weekdays" && weekend(day)) continue;
    const start = Date.parse(zonedTime(day, from, timeZone));
    const end = Date.parse(zonedTime(to <= from ? addDays(day, 1) : day, to, timeZone));
    if (at < end) return Math.max(at, start);
  }
  return at;
}

/** How long to pause for. */
export function pauseChoices(now: Date, timeZone: string): ScheduleChoice[] {
  const inMinutes = (label: string, minutes: number) => ({ label, at: new Date(now.getTime() + minutes * MINUTE).toISOString() });
  return [
    inMinutes("For 30 minutes", 30),
    inMinutes("For 1 hour", 60),
    inMinutes("For 2 hours", 120),
    ...scheduleChoices(now, timeZone).map((c) => ({ ...c, label: `Until ${c.label.replace(/^Next /, "").replace(/^Tomorrow/, "tomorrow")}` })),
  ];
}

/** "until 5:00 PM", "until tomorrow at 9:00 AM". */
export const untilText = (at: string, now: Date, timeZone: string): string => `until ${whenDue(at, now, timeZone).replace(/^today at /, "")}`;
