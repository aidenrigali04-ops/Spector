import { zonedTime } from "../crm/time";
import { occurrenceAt, parseRule, type Series } from "../calendar/recurrence";
import type { MeetingState } from "./index";

/*
 * When a meeting is, going by its calendar event as it stands now. A meeting copies its event's times when it's opened
 * from Calendar, and an event moves, or goes to the trash, without its meeting being opened again. What a client is told
 * can't wait for that.
 */

/** A meeting's event as the database gives it (private.meeting_on_calendar): one time of a series as it was changed on its own, or else the event's own row. */
export interface MeetingEvent {
  /** When it, or its series, went to the trash. */
  deleted_at: string | null;
  all_day: boolean;
  starts_at: string | null;
  ends_at: string | null;
  start_date: string | null;
  end_date: string | null;
  time_zone: string;
  /** The rule, when this is the series' own row. */
  recurrence: string | null;
  /** The key of the time the meeting is of, when this is the series' own row. */
  occurrence: string | null;
}

export interface MeetingTime {
  startsAt: string;
  endsAt: string;
  state: MeetingState;
}

/**
 * When it is, and whether it's still on. One that's completed or canceled is as the meeting says. Null when its series no
 * longer has that time (the series moved): when it is instead, only Calendar's own new time says.
 */
export function onCalendar(m: MeetingTime, event: MeetingEvent | null, now: Date): MeetingTime | null {
  const own = { startsAt: iso(m.startsAt), endsAt: iso(m.endsAt), state: m.state };
  if (!event || m.state !== "scheduled") return own;
  const times = timesOf(event);
  // One that has been keeps the time it had, whatever became of its series since.
  if (!times) return Date.parse(m.endsAt) <= now.getTime() ? own : null;
  // In the trash before it was over: it's off. Tidied away after: it still happened.
  const off = event.deleted_at !== null && Date.parse(event.deleted_at) < Date.parse(times.endsAt);
  return { ...times, state: off ? "canceled" : "scheduled" };
}

function timesOf(e: MeetingEvent): { startsAt: string; endsAt: string } | null {
  if (e.occurrence === null) return e.all_day ? days(e.start_date!, e.end_date!, e.time_zone) : { startsAt: iso(e.starts_at!), endsAt: iso(e.ends_at!) };
  const rule = e.recurrence === null ? null : parseRule(e.recurrence);
  if (!rule) {
    // It stopped repeating, and is one event at one of its times: this one, or another.
    const only = timesOf({ ...e, occurrence: null })!;
    return (e.all_day ? e.start_date : only.startsAt) === e.occurrence ? only : null;
  }
  const series: Series = e.all_day
    ? { allDay: true, startDate: e.start_date!, endDate: e.end_date!, timeZone: e.time_zone, rule }
    : { allDay: false, startsAt: iso(e.starts_at!), endsAt: iso(e.ends_at!), timeZone: e.time_zone, rule };
  const o = occurrenceAt(series, e.occurrence);
  if (!o) return null;
  return o.startsAt ? { startsAt: o.startsAt, endsAt: o.endsAt! } : days(o.startDate!, o.endDate!, e.time_zone);
}

const iso = (at: string) => new Date(at).toISOString();
const days = (from: string, to: string, timeZone: string) => ({ startsAt: zonedTime(from, "00:00", timeZone), endsAt: zonedTime(to, "00:00", timeZone) });
