import { calendarPrefs } from "@spector/core";
import type { BusyBlock, CalendarWeek, WeekEvent, WeekTask } from "@/server/calendar/week";

/*
 * Tests only: the calendar's data in New York, with today Wednesday, December 16, 2026, and every field an event has.
 */

export const DANA = "5eed0000-0000-4000-8000-00000000da7a";
export const SAM = "5eed0000-0000-4000-8000-000000005a77";
export const NY = "America/New_York";
export const TODAY = "2026-12-16";

/** A meeting of Dana's: 9:30 to 10:30 AM on the day given, or on today. */
export function anEvent(extra: Partial<WeekEvent> & { day?: string } = {}): WeekEvent {
  const { day = TODAY, ...own } = extra;
  return {
    id: "e1",
    calendar: "me",
    kind: "meeting",
    title: "Strategy call",
    allDay: false,
    startsAt: `${day}T14:30:00.000Z`,
    endsAt: `${day}T15:30:00.000Z`,
    startDate: null,
    endDate: null,
    timeZone: NY,
    location: null,
    videoUrl: null,
    description: null,
    court: null,
    judge: null,
    courtroom: null,
    deponent: null,
    courtReporter: null,
    visibility: "default",
    client: null,
    matter: null,
    organizer: { id: DANA, name: "Dana Okafor" },
    deadline: null,
    guests: [],
    myResponse: null,
    seriesId: null,
    occurrence: null,
    repeat: null,
    firstOccurrence: false,
    ...own,
  };
}

/** An all-day event; `end` is exclusive. */
export const allDay = (startDate: string, endDate: string, extra: Partial<WeekEvent> = {}): WeekEvent =>
  anEvent({ allDay: true, startsAt: null, endsAt: null, startDate, endDate, ...extra });

/** A deadline of Dana's on a day, done or not. */
export const aDeadline = (day: string, next: string, title: string, done = false): WeekEvent =>
  allDay(day, next, {
    id: `d-${title}`,
    calendar: "deadlines",
    kind: "deadline",
    title,
    deadline: {
      responsible: { id: DANA, name: "Dana Okafor" },
      backup: null,
      rule: null,
      triggerEvent: null,
      triggerDate: null,
      countDays: null,
      done: done ? { at: "2026-12-15T15:00:00.000Z", by: { id: DANA, name: "Dana Okafor" } } : null,
      critical: false,
      jurisdiction: null,
      triggerSource: null,
      review: null,
    },
  });

export const aBusyBlock = (day: string, extra: Partial<BusyBlock> = {}): BusyBlock => ({
  key: `b-${day}`,
  calendar: `member:${SAM}`,
  who: { id: SAM, name: "Sam Reyes" },
  allDay: false,
  startsAt: `${day}T20:00:00.000Z`,
  endsAt: `${day}T20:30:00.000Z`,
  startDate: null,
  endDate: null,
  ...extra,
});

/** A task due at 5 PM. */
export const aTask = (day: string, title = "Send the hearing summary", done = false): WeekTask => ({ id: `t-${title}`, title, dueAt: `${day}T22:00:00.000Z`, done, client: null, matter: null });

/** What's on the days given, from the calendars Dana shows. */
export function aWeek(days: string[], on: Partial<Pick<CalendarWeek, "events" | "busy" | "tasks" | "cut">> = {}): CalendarWeek {
  return {
    date: days[0]!,
    days,
    range: { from: `${days[0]}T05:00:00.000Z`, to: `${days.at(-1)}T05:00:00.000Z` },
    timeZone: NY,
    now: "2026-12-16T17:00:00.000Z",
    prefs: calendarPrefs(null, NY),
    today: TODAY,
    hours: { timeZone: NY, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" },
    events: [],
    busy: [],
    tasks: [],
    cut: false,
    calendars: [
      { id: "me", group: "mine", name: "Dana Okafor", shown: true, color: "blue" },
      { id: "deadlines", group: "mine", name: "Deadlines", shown: true, color: "red" },
      { id: "tasks", group: "mine", name: "Tasks", shown: true, color: "slate" },
      { id: `member:${SAM}`, group: "firm", name: "Sam Reyes", shown: true, color: "green" },
    ],
    ...on,
  };
}
