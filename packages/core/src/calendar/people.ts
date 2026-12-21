import { zonedParts, zonedTime } from "../crm/time";
import { clockLabel, timeRange, zoneCity, type Clock } from "./format";

/*
 * People on an event (M2, Slice 4a): guests' answers, working hours, and the free slots Find a time suggests.
 * Working hours are read on the person's own clock, whatever zone an event was set in.
 */

export const GUEST_RESPONSES = ["needs_action", "yes", "no", "maybe"] as const;
export type GuestResponse = (typeof GUEST_RESPONSES)[number];

/** The most guests one event takes. */
export const MAX_GUESTS = 50;

/** The longest note a guest leaves with an answer, as event_guests keeps it. */
export const MAX_GUEST_NOTE = 300;

/** What an out of office says when it declines an invitation, until its organizer writes their own. */
export const DEFAULT_DECLINE_NOTE = "Out of office. I'll reply when I'm back.";

/** A member's working hours: days of the week (0 is Sunday) and a start and end on their own clock ("09:00"). */
export interface WorkingHours {
  timeZone: string;
  days: number[];
  start: string;
  end: string;
}

/** 9 to 5, Monday to Friday, on the given clock: anyone who hasn't set their own. */
export const defaultHours = (timeZone: string): WorkingHours => ({ timeZone, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" });

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** Monday first, as a working week reads. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
};

function daysLabel(days: number[]): string {
  if (days.length === 7) return "every day";
  const order = WEEK_ORDER.filter((d) => days.includes(d));
  const runs: number[][] = [];
  for (const d of order) {
    const run = runs.at(-1);
    if (run && WEEK_ORDER.indexOf(d) === WEEK_ORDER.indexOf(run.at(-1)!) + 1) run.push(d);
    else runs.push([d]);
  }
  return runs
    .flatMap((run) => (run.length >= 3 ? [`${DAY_NAMES[run[0]!]}–${DAY_NAMES[run.at(-1)!]}`] : run.map((d) => DAY_NAMES[d]!)))
    .join(", ");
}

/** "9 AM – 5 PM, Mon–Fri", "1 – 5 PM, Mon, Tue"; "Off" with no days. */
export function hoursLabel(h: WorkingHours): string {
  if (h.days.length === 0) return "Off";
  const a = clockLabel(minutesOf(h.start));
  const b = clockLabel(minutesOf(h.end));
  const sameHalf = a.slice(-2) === b.slice(-2);
  return `${sameHalf ? a.slice(0, -3) : a} – ${b}, ${daysLabel(h.days)}`;
}

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/** Whether a timed event falls outside someone's hours on their clock: a day off, before or after, or across midnight. */
export function outsideHours(h: WorkingHours, startsAt: string, endsAt: string): boolean {
  if (h.days.length === 0) return false;
  const start = zonedParts(new Date(startsAt), h.timeZone);
  const end = zonedParts(new Date(endsAt), h.timeZone);
  if (!h.days.includes(weekday(start.date))) return true;
  // An end at midnight is the end of the start's day.
  const endMinutes = end.date === start.date ? minutesOf(end.time) : end.time === "00:00" && end.date > start.date ? 24 * 60 : Number.POSITIVE_INFINITY;
  return minutesOf(start.time) < minutesOf(h.start) || endMinutes > minutesOf(h.end);
}

const nextDay = (date: string, n = 1) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * The minutes of `day`, on the grid's clock (`timeZone`), that fall outside someone's hours: from 0 to 1440, in order.
 * Their hours are read on their own clock, so a colleague abroad works across the grid's midnight. Nothing when they
 * keep no hours.
 */
export function offHours(h: WorkingHours, day: string, timeZone: string): { start: number; end: number }[] {
  if (h.days.length === 0) return [];
  // On the grid's clock, not elapsed time: on the day clocks change, 9 AM is still 9 hours down.
  const work = [-1, 0, 1]
    .map((n) => nextDay(day, n))
    .filter((d) => h.days.includes(weekday(d)))
    .map((d) => spanOnDay(zonedTime(d, h.start, h.timeZone), zonedTime(d, h.end, h.timeZone), day, timeZone))
    .filter((w) => w !== null)
    .sort((a, b) => a.start - b.start);
  const off: { start: number; end: number }[] = [];
  let at = 0;
  for (const w of work) {
    if (w.start > at) off.push({ start: at, end: w.start });
    at = Math.max(at, w.end);
  }
  if (at < 24 * 60) off.push({ start: at, end: 24 * 60 });
  return off;
}

/** Where a span falls on `day`'s column, in minutes on the grid's clock (0 to 1440), cut at either midnight; null off it. */
export function spanOnDay(from: string, to: string, day: string, timeZone: string): { start: number; end: number } | null {
  const dayStart = Date.parse(zonedTime(day, "00:00", timeZone));
  const dayEnd = Date.parse(zonedTime(nextDay(day), "00:00", timeZone));
  const s = Math.max(Date.parse(from), dayStart);
  const e = Math.min(Date.parse(to), dayEnd);
  if (e <= s) return null;
  const minuteOf = (t: number) => (t >= dayEnd ? 24 * 60 : minutesOf(zonedParts(new Date(t), timeZone).time));
  return { start: minuteOf(s), end: minuteOf(e) };
}

const SHORT_DAY = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

/** A suggested slot as Find a time offers it: "Tue, Dec 15, 2 – 3 PM", on the given clock. */
export function slotLabel(startsAt: string, endsAt: string, timeZone: string, hours: Clock = "12"): string {
  const day = zonedParts(new Date(startsAt), timeZone).date;
  return `${SHORT_DAY.format(new Date(`${day}T12:00:00Z`))}, ${timeRange(startsAt, endsAt, timeZone, hours)}`;
}

const STEP = 15 * 60_000;

/**
 * Up to `count` free slots of `length` minutes on `day` (read on `timeZone`), at 15-minute steps, when every person
 * is inside their hours and busy with nothing; one after another, never overlapping. A slot may end as a meeting
 * starts. When nobody keeps hours, the day's 9 to 5 stands in.
 */
export function suggestSlots(input: {
  day: string;
  timeZone: string;
  length: number;
  people: { busy: { from: string; to: string }[]; hours: WorkingHours }[];
  after?: string;
  count?: number;
}): { startsAt: string; endsAt: string }[] {
  const { day, timeZone, length, people, after, count = 3 } = input;
  const keepers = people.filter((p) => p.hours.days.length > 0);
  const fallback = keepers.length === 0 ? [defaultHours(timeZone)] : [];
  const busy = people.flatMap((p) => p.busy.map((b) => [Date.parse(b.from), Date.parse(b.to)] as const));
  const dayStart = Date.parse(zonedTime(day, "00:00", timeZone));
  const dayEnd = Date.parse(zonedTime(nextDay(day), "00:00", timeZone));
  const floor = after === undefined ? dayStart : Math.max(dayStart, Math.ceil((Date.parse(after) - dayStart) / STEP) * STEP + dayStart);
  const out: { startsAt: string; endsAt: string }[] = [];
  for (let s = floor; s + length * 60_000 <= dayEnd && out.length < count; s += STEP) {
    const e = s + length * 60_000;
    const startsAt = new Date(s).toISOString();
    const endsAt = new Date(e).toISOString();
    if ([...keepers.map((p) => p.hours), ...fallback].some((h) => outsideHours(h, startsAt, endsAt))) continue;
    if (busy.some(([from, to]) => from < e && to > s)) continue;
    out.push({ startsAt, endsAt });
    s = e - STEP;
  }
  return out;
}

/** A person's day as Find a time reads it: their hours, and when they're busy (out of office or otherwise). */
export interface DayOf {
  name: string;
  hours: WorkingHours;
  busy: { from: string; to: string; away: boolean }[];
}

/**
 * The editor's warnings under its guests, one per person: out of office when the event overlaps their out of office,
 * otherwise outside working hours when a timed event falls outside them on their clock. They warn; the event saves.
 */
export function guestWarnings(input: {
  event: { allDay: boolean; startsAt: string | null; endsAt: string | null; startDate: string | null; endDate: string | null; timeZone: string };
  people: DayOf[];
}): string[] {
  const { event, people } = input;
  const span = event.allDay
    ? event.startDate && event.endDate
      ? [Date.parse(zonedTime(event.startDate, "00:00", event.timeZone)), Date.parse(zonedTime(event.endDate, "00:00", event.timeZone))]
      : null
    : event.startsAt && event.endsAt
      ? [Date.parse(event.startsAt), Date.parse(event.endsAt)]
      : null;
  if (!span || Number.isNaN(span[0]) || Number.isNaN(span[1]) || span[1]! <= span[0]!) return [];
  const [from, to] = span as [number, number];
  return people.flatMap((p) => {
    if (p.busy.some((b) => b.away && Date.parse(b.from) < to && Date.parse(b.to) > from)) return [`${p.name} is out of office`];
    if (event.allDay || !outsideHours(p.hours, event.startsAt!, event.endsAt!)) return [];
    const clock = p.hours.timeZone === event.timeZone ? "" : `, ${zoneCity(p.hours.timeZone)} time`;
    return [`${p.name} is outside working hours (${hoursLabel(p.hours)}${clock})`];
  });
}

const RESPONSE_LABELS: Record<GuestResponse, string> = { yes: "Going", no: "Not going", maybe: "Maybe", needs_action: "Awaiting" };

/** "Going", "Not going", "Maybe", "Awaiting". */
export function responseLabel(r: GuestResponse): string {
  return RESPONSE_LABELS[r];
}

/** "2 yes, 1 maybe, 1 awaiting": the answers so far, none left out but the ones nobody gave. */
export function guestSummary(guests: { response: GuestResponse }[]): string {
  const counts = { yes: 0, no: 0, maybe: 0, needs_action: 0 };
  for (const g of guests) counts[g.response] += 1;
  return (
    [
      [counts.yes, "yes"],
      [counts.no, "no"],
      [counts.maybe, "maybe"],
      [counts.needs_action, "awaiting"],
    ] as const
  )
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}`)
    .join(", ");
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

export type WorkingHoursField = "timeZone" | "days" | "start" | "end";

/** The working hours dialog's fields, checked the way calendar_settings checks them. */
export function parseWorkingHours(raw: unknown): { ok: true; value: WorkingHours } | { ok: false; field: WorkingHoursField; message: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const zone = r.timeZone;
  let known = typeof zone === "string" && zone !== "";
  if (known) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: zone as string });
    } catch {
      known = false;
    }
  }
  if (!known) return { ok: false, field: "timeZone", message: "Choose a time zone" };
  if (!Array.isArray(r.days) || r.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return { ok: false, field: "days", message: "Choose the days" };
  if (typeof r.start !== "string" || !CLOCK.test(r.start)) return { ok: false, field: "start", message: "Choose a start time" };
  if (typeof r.end !== "string" || !CLOCK.test(r.end)) return { ok: false, field: "end", message: "Choose an end time" };
  if (r.end <= r.start) return { ok: false, field: "end", message: "Ends before it starts" };
  return { ok: true, value: { timeZone: zone as string, days: [...new Set(r.days as number[])].sort((a, b) => a - b), start: r.start, end: r.end } };
}
