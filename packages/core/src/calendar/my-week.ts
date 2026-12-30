import type { RecordLink } from "../ai-records";
import { zonedParts } from "../crm/time";
import type { ReviewState } from "./confirmation";
import { offHours, spanOnDay, type GuestResponse, type WorkingHours } from "./people";
import { addDays, rangeFor } from "./week";

/*
 * My week (Calendar's AI, part 6): what of a person's own week needs a look. Their deadlines and tasks, times they're
 * booked twice and days with little room left are worked out here, by code, whichever calendars they show. What needs
 * preparing is Spector's to say (packages/brain/src/features/calendar/week.ts), when they ask.
 */

interface Named {
  id: string;
  name: string;
}

/** What's read of each event: as the week view has it (apps/web/src/server/calendar/week.ts). */
export interface OwnEvent {
  id: string;
  kind: string;
  title: string;
  allDay: boolean;
  startsAt: string | null;
  endsAt: string | null;
  startDate: string | null;
  /** The day after an all-day event's last. */
  endDate: string | null;
  /** The series an occurrence (whose id is its series') or one changed on its own (its own id) belongs to. */
  seriesId: string | null;
  occurrence: string | null;
  client: Named | null;
  matter: Named | null;
  organizer: { id: string };
  myResponse: GuestResponse | null;
  deadline: { responsible: { id: string }; backup: { id: string } | null; done: object | null; review: { state: ReviewState } | null } | null;
}

export interface MyDeadline {
  id: string;
  /** Which one of a series, by its key; null for one with an address of its own. */
  at: string | null;
  title: string;
  /** YYYY-MM-DD. */
  day: string;
  overdue: boolean;
  /** They're its backup, and somebody else is responsible. */
  backup: boolean;
  /** A critical one nobody has confirmed, or whose dates disagree: its day isn't to be relied on yet. */
  unverified: Exclude<ReviewState, "confirmed"> | null;
  matter: Named | null;
  client: Named | null;
}
export interface MyTask {
  id: string;
  title: string;
  dueAt: string;
  overdue: boolean;
  matter: Named | null;
  client: Named | null;
}
export interface MyMeeting {
  id: string;
  /** As a deadline's. */
  at: string | null;
  title: string;
  allDay: boolean;
  startsAt: string | null;
  endsAt: string | null;
  startDate: string | null;
  endDate: string | null;
  /** They haven't said whether they're coming. */
  unanswered: boolean;
}
export interface MyWeek {
  days: string[];
  today: string;
  timeZone: string;
  /** Not done yet, the soonest first. */
  deadlines: MyDeadline[];
  /** Times they're in more than one place: each the events that run into one another on a day, or on each of several (`to`). */
  clashes: { day: string; to: string; events: MyMeeting[] }[];
  /** Working days still to come with little room left, in minutes. */
  full: { day: string; booked: number; open: number }[];
  /** Not done yet, the soonest first. */
  tasks: MyTask[];
  /** There was more than was read, so something may not be here. */
  cut: boolean;
}

/** A day is nearly full when this much of its working hours is taken. */
export const NEARLY_FULL = 0.75;

/** Which one of its series an event is, for its address: one changed on its own has an id of its own. */
export const whichOne = (e: Pick<OwnEvent, "id" | "seriesId" | "occurrence">): string | null => (e.seriesId === e.id ? e.occurrence : null);

const dayOf = (e: OwnEvent, timeZone: string) => (e.allDay ? e.startDate! : zonedParts(new Date(e.startsAt!), timeZone).date);

/** A deadline of theirs that isn't done; null for any other event. */
export function ownDeadline(e: OwnEvent, me: string, today: string, timeZone: string): MyDeadline | null {
  if (!e.deadline || e.deadline.done) return null;
  const responsible = e.deadline.responsible.id === me;
  if (!responsible && e.deadline.backup?.id !== me) return null;
  const day = dayOf(e, timeZone);
  const state = e.deadline.review?.state;
  return { id: e.id, at: whichOne(e), title: e.title, day, overdue: day < today, backup: !responsible, unverified: state && state !== "confirmed" ? state : null, matter: e.matter, client: e.client };
}

/** Whether they're at it: theirs, or one they're invited to and haven't declined. A deadline is nobody's hours. */
export const goingTo = (e: OwnEvent, me: string): boolean => e.kind !== "deadline" && (e.organizer.id === me || (e.myResponse !== null && e.myResponse !== "no"));

type Timed = Pick<OwnEvent, "allDay" | "startsAt" | "endsAt" | "startDate" | "endDate">;

/** The part of a day that each of these takes, in what the clock has passed: all of it for one that has no hours. */
function partOf(day: string, e: Timed, timeZone: string): { from: number; to: number } | null {
  const its = rangeFor([day], timeZone);
  const [start, end] = [Date.parse(its.from), Date.parse(its.to)];
  if (e.allDay) return e.startDate! <= day && day < e.endDate! ? { from: start, to: end } : null;
  const [from, to] = [Math.max(Date.parse(e.startsAt!), start), Math.min(Date.parse(e.endsAt!), end)];
  return from < to ? { from, to } : null;
}

/** Runs of events that overlap on a day, each of more than one. Ending as another starts is no overlap. */
function overlapping<T extends Timed>(day: string, events: readonly T[], timeZone: string): T[][] {
  const runs: { until: number; events: T[] }[] = [];
  const parts = events.flatMap((e) => {
    const part = partOf(day, e, timeZone);
    return part ? [{ e, ...part }] : [];
  });
  for (const { e, from, to } of parts.toSorted((a, b) => a.from - b.from)) {
    const last = runs.at(-1);
    if (last && from < last.until) {
      last.events.push(e);
      last.until = Math.max(last.until, to);
    } else runs.push({ until: to, events: [e] });
  }
  return runs.filter((r) => r.events.length > 1).map((r) => r.events);
}

/** What overlaps on these days. The same events over several days in a row are said once. */
function clashesOn(days: readonly string[], events: readonly MyMeeting[], timeZone: string): MyWeek["clashes"] {
  const out: MyWeek["clashes"] = [];
  for (const day of days)
    for (const run of overlapping(day, events, timeZone)) {
      const same = out.find((c) => addDays(c.to, 1) === day && c.events.length === run.length && c.events.every((e) => run.includes(e)));
      if (same) same.to = day;
      else out.push({ day, to: day, events: run });
    }
  return out;
}

/** The minutes that any of these spans covers. */
function covered(spans: readonly { start: number; end: number }[]): number {
  let [total, at] = [0, 0];
  for (const s of spans.toSorted((a, b) => a.start - b.start)) {
    total += Math.max(0, s.end - Math.max(s.start, at));
    at = Math.max(at, s.end);
  }
  return total;
}

/** The working minutes of a day, and how many of them these events take. Time away is no working time. */
function roomOn(day: string, events: readonly OwnEvent[], hours: WorkingHours, timeZone: string): { booked: number; open: number } {
  const spans = (some: readonly OwnEvent[]) =>
    some.flatMap((e) => (e.allDay ? (partOf(day, e, timeZone) ? [{ start: 0, end: 24 * 60 }] : []) : (spanOnDay(e.startsAt!, e.endsAt!, day, timeZone) ?? [])));
  const off = [...offHours(hours, day, timeZone), ...spans(events.filter((e) => e.kind === "out_of_office"))];
  const taken = spans(events.filter((e) => e.kind !== "out_of_office"));
  // What's off and what's taken, less what's off, is what's taken of the hours that are open.
  return { open: 24 * 60 - covered(off), booked: covered([...off, ...taken]) - covered(off) };
}

export function myWeek(input: {
  events: readonly OwnEvent[];
  tasks: readonly Omit<MyTask, "overdue">[];
  /** Deadlines from before these days that aren't done. */
  late?: readonly MyDeadline[];
  days: string[];
  hours: WorkingHours;
  me: string;
  now: Date;
  timeZone: string;
  cut?: boolean;
}): MyWeek {
  const { events, days, hours, me, now, timeZone } = input;
  const today = zonedParts(now, timeZone).date;
  const going = events.filter((e) => goingTo(e, me));
  const ahead = going
    .filter((e) => (e.allDay ? e.endDate! > today : Date.parse(e.endsAt!) > now.getTime()))
    .map(({ allDay, startsAt, endsAt, startDate, endDate, ...e }): MyMeeting => ({ id: e.id, at: whichOne(e), title: e.title, allDay, startsAt, endsAt, startDate, endDate, unanswered: e.organizer.id !== me && e.myResponse === "needs_action" }));
  return {
    days,
    today,
    timeZone,
    // One that runs on into these days was due before them: it's among what's late, or another week's.
    deadlines: [...(input.late ?? []), ...events.flatMap((e) => ownDeadline(e, me, today, timeZone) ?? []).filter((d) => days.includes(d.day))].toSorted((a, b) => a.day.localeCompare(b.day)),
    clashes: clashesOn(days.filter((day) => day >= today), ahead, timeZone),
    // With no hours kept, no day is said to be full. A day's room is counted with what's over of it too: the morning's meetings took their time.
    full: hours.days.length
      ? days.flatMap((day) => {
          const { booked, open } = roomOn(day, going, hours, timeZone);
          return day >= today && open > 0 && booked >= open * NEARLY_FULL ? [{ day, booked, open }] : [];
        })
      : [],
    tasks: input.tasks.map((t) => ({ ...t, overdue: Date.parse(t.dueAt) < now.getTime() })).toSorted((a, b) => a.dueAt.localeCompare(b.dueAt)),
    cut: input.cut ?? false,
  };
}

/** "45 min", "6 h", "6 h 30 min". */
export function hoursAndMinutes(minutes: number): string {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return [h ? `${h} h` : null, m || !h ? `${m} min` : null].filter(Boolean).join(" ");
}

/** The most events What needs preparing reads for at once: each brings a matter and its client, and that many are read together. */
export const PREPARE_EVENTS = 6;

/** An event ahead that What needs preparing would read for. */
export interface EventAhead {
  id: string;
  at: string | null;
  title: string;
  /** YYYY-MM-DD, on the person's clock. */
  day: string;
}

/** What My week says of the days on screen, and what Spector could be asked of them. */
export interface MyWeekRead {
  week: MyWeek;
  /** Hearings, depositions, meetings and consultations still ahead that are on a client or a matter. Null when Spector can't be asked. */
  ahead: EventAhead[] | null;
}

/** One thing that's still to be got ready before an event, as Spector says it, from the firm's records. */
export interface ToPrepare {
  event: EventAhead;
  text: string;
  /** What it rests on: never none. */
  records: RecordLink[];
  /** Figures, days and quotations in it that aren't in those records: to check before using. */
  unsure: string[];
}

export type WeekPrep =
  /** `dropped`: how many were left out because they named no record of their event's own, or no event of the week. */
  | { status: "answered"; items: ToPrepare[]; dropped: number; /** As much as is listed at once came back, so there may be more. */ full?: true }
  /** Nothing on file is still open before these events, as far as it was read (`notRead`). */
  | { status: "nothing" }
  /** None of the events was read: `notRead` says why. */
  | { status: "unread" }
  | { status: "unbacked" }
  | { status: "refused" };

export interface WeekPrepAnswer {
  prep: WeekPrep;
  /** What wasn't read, in sentences for the person. */
  notRead: string[];
}
