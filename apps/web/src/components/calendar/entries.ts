import { addDays, clockLabel, timeRange, wallMinutes, zonedParts, type AllDayItem, type Clock } from "@spector/core";
import type { BusyBlock, WeekEvent, WeekTask } from "@/server/calendar/week";
import { eventKey } from "./occurrence";

/*
 * What's on the calendar as items on days: the row above the hours, a month's days and the schedule's lines are all
 * made of these. An all-day item sorts before a timed one, and timed ones by when they start (`order`). An open
 * deadline is placed before either (`first`), so a crowded day never hides it behind a colleague's Busy; so is the
 * event the address names, whose card opens beside it.
 */

/** The events, Busy blocks and tasks on screen. */
export interface WeekItems {
  events: WeekEvent[];
  busy: BusyBlock[];
  tasks: WeekTask[];
}

export type DayEntry = AllDayItem &
  ({ type: "event"; event: WeekEvent } | { type: "busy"; busy: BusyBlock } | { type: "task"; task: WeekTask }) & {
    /** When it starts and ends, for one with a time: null for an all-day one, and a task. */
    timed: { startsAt: string; endsAt: string } | null;
  };

export const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** A deadline not yet done. */
export const openDeadline = (event: WeekEvent) => event.kind === "deadline" && !event.deadline?.done;

type When = Pick<WeekEvent, "allDay" | "startsAt" | "endsAt" | "startDate" | "endDate">;

/** The days an event or a Busy block is on, the end exclusive: one that ends at midnight isn't on the next day. */
function daysOf(e: When, timeZone: string): Pick<DayEntry, "startDate" | "endDate" | "order" | "timed"> {
  if (e.allDay) return { startDate: e.startDate!, endDate: e.endDate!, timed: null };
  const dayOf = (at: number) => zonedParts(new Date(at), timeZone).date;
  return {
    startDate: dayOf(Date.parse(e.startsAt!)),
    endDate: nextDay(dayOf(Date.parse(e.endsAt!) - 1)),
    order: e.startsAt!,
    timed: { startsAt: e.startsAt!, endsAt: e.endsAt! },
  };
}

/** Everything on screen as items on the firm's days, in no order yet. */
export function dayEntries(items: WeekItems, timeZone: string): DayEntry[] {
  return [
    ...items.events.map((event): DayEntry => ({ id: `e:${eventKey(event)}`, ...daysOf(event, timeZone), first: openDeadline(event) || event.named === true, type: "event", event })),
    ...items.busy.map((busy): DayEntry => ({ id: `b:${busy.key}`, ...daysOf(busy, timeZone), type: "busy", busy })),
    ...items.tasks.map((task): DayEntry => {
      const day = zonedParts(new Date(task.dueAt), timeZone).date;
      return { id: `t:${task.id}`, startDate: day, endDate: nextDay(day), order: task.dueAt, timed: null, type: "task", task };
    }),
  ];
}

/** A day's entries in order: all day first, then by when they start. */
export function entriesOn(entries: DayEntry[], day: string): DayEntry[] {
  return entries
    .filter((e) => e.startDate <= day && day < e.endDate)
    .sort((a, b) => ((a.order ?? "") < (b.order ?? "") ? -1 : (a.order ?? "") > (b.order ?? "") ? 1 : a.id.localeCompare(b.id)));
}

/** When an entry is, on one of its days: a call over midnight has an evening and a morning. */
export function timeOn(entry: DayEntry, day: string, timeZone: string, hours: Clock = "12"): string {
  if (!entry.timed) return "All day";
  const { startsAt, endsAt } = entry.timed;
  const clock = (at: string) => clockLabel(wallMinutes(new Date(at), timeZone), hours);
  if (entry.endDate === addDays(day, 1)) return entry.startDate === day ? timeRange(startsAt, endsAt, timeZone, hours) : `Until ${clock(endsAt)}`;
  if (entry.startDate !== day) return "All day";
  return Date.parse(endsAt) - Date.parse(startsAt) < 86_400_000 ? timeRange(startsAt, endsAt, timeZone, hours) : `From ${clock(startsAt)}`;
}

const daysFrom = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Which of its days this is, "day 2 of 3". A call over midnight is one evening's, not day 1 of 2. */
export function dayOf(entry: DayEntry, day: string): { n: number; of: number } {
  const of = daysFrom(entry.startDate, entry.endDate);
  return entry.timed && of === 2 ? { n: 1, of: 1 } : { n: daysFrom(entry.startDate, day) + 1, of };
}
