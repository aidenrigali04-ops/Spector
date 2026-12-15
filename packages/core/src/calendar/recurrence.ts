import { zonedParts, zonedTime } from "../crm/time";
import { daysBetween } from "./deadlines";
import { addDays } from "./week";

/*
 * Repeating events (M2, Slice 4b): the subset of RFC 5545's RRULE that Google Calendar's Repeat menu makes, read,
 * written and worked out into occurrences for a range. A series is one event with a rule; its occurrences are never
 * stored. A timed series keeps its clock (9 AM stays 9 AM across daylight saving) and its real length; an all-day one
 * repeats by date. The series' start is always its first occurrence, as Google and Outlook draw it. Weeks start on
 * Monday for "every 2 weeks", RFC 5545's default, so a rule reads the same in any calendar it's sent to.
 */

export type RepeatFreq = "daily" | "weekly" | "monthly" | "yearly";
export type RepeatEnds = { never: true } | { until: string } | { count: number };
export type MonthlyOn = { day: number } | { nth: 1 | 2 | 3 | 4 | -1; weekday: number };

export interface Repeat {
  freq: RepeatFreq;
  /** Every how many days, weeks, months or years: 1 to 99. */
  interval: number;
  /** A weekly series' weekdays, 0 = Sunday, in order; left out, the start's weekday. */
  days?: number[];
  /** A monthly series' day of the month, or its nth (or last) weekday; left out, the start's day of the month. */
  monthly?: MonthlyOn;
  /** Never; until a day on the series' clock, that day included; or after a number of times, the start counted. */
  ends: RepeatEnds;
}

export type Series =
  | { allDay: false; startsAt: string; endsAt: string; timeZone: string; rule: Repeat }
  | { allDay: true; startDate: string; endDate: string; timeZone: string; rule: Repeat };

/** One occurrence, keyed by its original start: an ISO instant when timed, a date when all-day. */
export interface Occurrence {
  key: string;
  startsAt: string | null;
  endsAt: string | null;
  startDate: string | null;
  endDate: string | null;
}

export const MAX_REPEAT_COUNT = 730;
export const MAX_REPEAT_INTERVAL = 99;
/** The most occurrences one range gives back. */
export const MAX_OCCURRENCES = 1000;

const CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ORDINALS: Record<number, string> = { 1: "first", 2: "second", 3: "third", 4: "fourth", [-1]: "last" };
const FREQS: Record<string, RepeatFreq> = { DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" };
const DAY = 86_400_000;
/** A guard on the periods one walk may visit (a rule like "every 3 years on February 29" can skip many). */
const MAX_PERIODS = 20_000;

const parts = (day: string) => day.split("-").map(Number) as [number, number, number];
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;
const isDay = (day: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const [y, m, d] = parts(day);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);
};
const integer = (text: string, min: number, max: number) => (/^\d{1,4}$/.test(text) && Number(text) >= min && Number(text) <= max ? Number(text) : null);

/** A rule as text (FREQ, INTERVAL, BYDAY, BYMONTHDAY, COUNT, UNTIL; "RRULE:" and any case allowed), or null when it's anything else. */
export function parseRule(text: string): Repeat | null {
  const body = text.trim().toUpperCase().replace(/^RRULE:/, "");
  if (!body) return null;
  const fields = new Map<string, string>();
  for (const part of body.split(";")) {
    const [key, value, extra] = part.split("=");
    if (!key || value === undefined || extra !== undefined || fields.has(key)) return null;
    fields.set(key, value);
  }
  const freq = FREQS[fields.get("FREQ") ?? ""];
  if (!freq) return null;
  for (const key of fields.keys()) if (!["FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY", "COUNT", "UNTIL"].includes(key)) return null;

  const interval = fields.has("INTERVAL") ? integer(fields.get("INTERVAL")!, 1, MAX_REPEAT_INTERVAL) : 1;
  if (interval === null) return null;
  const rule: Repeat = { freq, interval, ends: { never: true } };

  const byDay = fields.get("BYDAY");
  const byMonthDay = fields.get("BYMONTHDAY");
  if (freq === "weekly") {
    if (byMonthDay !== undefined) return null;
    if (byDay !== undefined) {
      const days = byDay.split(",").map((c) => CODES.indexOf(c));
      if (days.some((d) => d < 0)) return null;
      rule.days = [...new Set(days)].sort((a, b) => a - b);
    }
  } else if (freq === "monthly") {
    if (byDay !== undefined && byMonthDay !== undefined) return null;
    if (byMonthDay !== undefined) {
      const day = integer(byMonthDay, 1, 31);
      if (day === null) return null;
      rule.monthly = { day };
    }
    if (byDay !== undefined) {
      const m = /^(-1|[1-4])(SU|MO|TU|WE|TH|FR|SA)$/.exec(byDay);
      if (!m) return null;
      rule.monthly = { nth: Number(m[1]) as 1 | 2 | 3 | 4 | -1, weekday: CODES.indexOf(m[2]!) };
    }
  } else if (byDay !== undefined || byMonthDay !== undefined) {
    return null;
  }

  const count = fields.get("COUNT");
  const until = fields.get("UNTIL");
  if (count !== undefined && until !== undefined) return null;
  if (count !== undefined) {
    const n = integer(count, 1, MAX_REPEAT_COUNT);
    if (n === null) return null;
    rule.ends = { count: n };
  }
  if (until !== undefined) {
    const day = /^\d{8}$/.test(until) ? `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6)}` : "";
    if (!isDay(day)) return null;
    rule.ends = { until: day };
  }
  return rule;
}

/** The rule as text, its parts always in the same order, so two equal rules read the same. */
export function ruleText(r: Repeat): string {
  const out = [`FREQ=${r.freq.toUpperCase()}`];
  if (r.interval !== 1) out.push(`INTERVAL=${r.interval}`);
  if (r.freq === "weekly" && r.days?.length) out.push(`BYDAY=${[...new Set(r.days)].sort((a, b) => a - b).map((d) => CODES[d]).join(",")}`);
  if (r.freq === "monthly" && r.monthly) out.push("day" in r.monthly ? `BYMONTHDAY=${r.monthly.day}` : `BYDAY=${r.monthly.nth}${CODES[r.monthly.weekday]}`);
  if ("count" in r.ends) out.push(`COUNT=${r.ends.count}`);
  if ("until" in r.ends) out.push(`UNTIL=${r.ends.until.replaceAll("-", "")}`);
  return out.join(";");
}

/** The rule with what it leaves to the start day spelled out: a weekly series' weekday, a monthly one's day. */
export function withDefaults(r: Repeat, startDay: string): Repeat {
  if (r.freq === "weekly" && !r.days?.length) return { ...r, days: [weekday(startDay)] };
  if (r.freq === "monthly" && !r.monthly) return { ...r, monthly: { day: parts(startDay)[2] } };
  return r;
}

/** The nth (1–4) or last (−1) `weekdayOf` in a month, as a date. */
function nthWeekday(year: number, month: number, nth: number, weekdayOf: number): string {
  if (nth === -1) {
    const last = daysIn(year, month);
    const back = (weekday(ymd(year, month, last)) - weekdayOf + 7) % 7;
    return ymd(year, month, last - back);
  }
  const first = (weekdayOf - weekday(ymd(year, month, 1)) + 7) % 7;
  return ymd(year, month, 1 + first + (nth - 1) * 7);
}

/**
 * The dates the rule falls on, in order, from the start (always the first). With `near`, a series that isn't counted
 * starts its walk at the period holding that day, rather than walking from the start.
 */
function* datesOf(rule: Repeat, start: string, near?: string): Generator<string> {
  const r = withDefaults(rule, start);
  const [sy, sm] = parts(start);
  const jump = near && !("count" in r.ends) && near > start;
  let k = 0;
  if (r.freq === "daily") {
    if (jump) k = Math.max(0, Math.floor(daysBetween(start, near) / r.interval) - 1);
  } else if (r.freq === "weekly") {
    if (jump) k = Math.max(0, Math.floor(daysBetween(start, near) / (7 * r.interval)) - 1);
  } else if (r.freq === "monthly") {
    if (jump) {
      const [ny, nm] = parts(near);
      k = Math.max(0, Math.floor((ny * 12 + nm - (sy * 12 + sm)) / r.interval) - 1);
    }
  } else if (jump) {
    k = Math.max(0, Math.floor((parts(near)[0] - sy) / r.interval) - 1);
  }
  if (k === 0) yield start;
  const monday = addDays(start, -((weekday(start) + 6) % 7));
  for (let visited = 0; visited < MAX_PERIODS; visited++, k++) {
    let dates: string[];
    if (r.freq === "daily") {
      dates = [addDays(start, k * r.interval)];
    } else if (r.freq === "weekly") {
      const week = addDays(monday, k * 7 * r.interval);
      dates = r.days!.map((d) => addDays(week, (d + 6) % 7)).sort();
    } else if (r.freq === "monthly") {
      const index = sy * 12 + (sm - 1) + k * r.interval;
      const [y, m] = [Math.floor(index / 12), (index % 12) + 1];
      const on = r.monthly!;
      dates = "day" in on ? (on.day <= daysIn(y, m) ? [ymd(y, m, on.day)] : []) : [nthWeekday(y, m, on.nth, on.weekday)];
    } else {
      const y = sy + k * r.interval;
      const [, m, d] = parts(start);
      dates = d <= daysIn(y, m) ? [ymd(y, m, d)] : [];
    }
    for (const date of dates) if (date > start) yield date;
  }
}

/** The series' start, day and clock, on its own zone, and its length. */
function shape(s: Series) {
  if (s.allDay) return { day: s.startDate, clock: "00:00", span: daysBetween(s.startDate, s.endDate) };
  const at = zonedParts(new Date(s.startsAt), s.timeZone);
  return { day: at.date, clock: at.time, span: Date.parse(s.endsAt) - Date.parse(s.startsAt) };
}

function occurrenceOn(s: Series, date: string, clock: string, span: number): Occurrence {
  if (s.allDay) return { key: date, startsAt: null, endsAt: null, startDate: date, endDate: addDays(date, span) };
  const startsAt = zonedTime(date, clock, s.timeZone);
  return { key: startsAt, startsAt, endsAt: new Date(Date.parse(startsAt) + span).toISOString(), startDate: null, endDate: null };
}

/** Every occurrence, in order, as far as the rule's end; `near` lets an open series start its walk close to a day. */
function* walk(s: Series, near?: string): Generator<Occurrence> {
  const { day, clock, span } = shape(s);
  const ends = s.rule.ends;
  let n = 0;
  for (const date of datesOf(s.rule, day, near)) {
    if ("until" in ends && date > ends.until) return;
    yield occurrenceOn(s, date, clock, span);
    if ("count" in ends && ++n >= ends.count) return;
  }
}

/**
 * The occurrences that overlap a range (instants; all-day ones read at midnight on `range.timeZone`, as the week is),
 * leaving out the keys in `skip` (exceptions). At most 1,000.
 */
export function occurrences(s: Series, range: { from: string; to: string; timeZone: string }, skip?: ReadonlySet<string>): Occurrence[] {
  const { span } = shape(s);
  const back = s.allDay ? span + 1 : Math.ceil(span / DAY) + 1;
  const near = addDays(zonedParts(new Date(range.from), s.timeZone).date, -back);
  const from = Date.parse(range.from);
  const to = Date.parse(range.to);
  const out: Occurrence[] = [];
  for (const o of walk(s, near)) {
    const start = o.startsAt ? Date.parse(o.startsAt) : Date.parse(zonedTime(o.startDate!, "00:00", range.timeZone));
    if (start >= to) break;
    const end = o.endsAt ? Date.parse(o.endsAt) : Date.parse(zonedTime(o.endDate!, "00:00", range.timeZone));
    if (end > from && !skip?.has(o.key)) out.push(o);
    if (out.length >= MAX_OCCURRENCES) break;
  }
  return out;
}

/** One of the series' occurrences by its key, with its own times, or null when the key isn't one. */
export function occurrenceAt(s: Series, key: string): Occurrence | null {
  let from: string;
  if (s.allDay) {
    if (!isDay(key)) return null;
    from = zonedTime(key, "00:00", s.timeZone);
  } else {
    const at = Date.parse(key);
    if (Number.isNaN(at) || new Date(at).toISOString() !== key) return null;
    from = key;
  }
  const range = { from, to: new Date(Date.parse(from) + 1).toISOString(), timeZone: s.timeZone };
  return occurrences(s, range).find((o) => o.key === key) ?? null;
}

/**
 * Where a series starts when one of its occurrences (`key`) moves to `to` and the change is for all events: the same
 * number of days later, at the occurrence's new clock time (read in `timeZone`, the zone it's now set in), for its new
 * length. All-day series move by days; one turned timed (or all-day) moves by days and takes the new shape.
 */
export function shiftSeries(
  s: Series,
  key: string,
  to: { startsAt: string; endsAt: string } | { startDate: string; endDate: string },
  timeZone: string = s.timeZone,
): { startsAt: string; endsAt: string } | { startDate: string; endDate: string } {
  const firstDay = s.allDay ? s.startDate : zonedParts(new Date(s.startsAt), s.timeZone).date;
  const keyDay = s.allDay ? key : zonedParts(new Date(key), s.timeZone).date;
  if ("startDate" in to) {
    const startDate = addDays(firstDay, daysBetween(keyDay, to.startDate));
    return { startDate, endDate: addDays(startDate, daysBetween(to.startDate, to.endDate)) };
  }
  const moved = zonedParts(new Date(to.startsAt), timeZone);
  const startsAt = zonedTime(addDays(firstDay, daysBetween(keyDay, moved.date)), moved.time, timeZone);
  return { startsAt, endsAt: new Date(Date.parse(startsAt) + Date.parse(to.endsAt) - Date.parse(to.startsAt)).toISOString() };
}

/** Whether `key` is one of the series' occurrences. */
export function isOccurrence(s: Series, key: string): boolean {
  return occurrenceAt(s, key) !== null;
}

/**
 * The last day any occurrence touches, on the series' clock, or null for a series that never ends. For one that ends
 * on a day it's worked out as if an occurrence fell on that day, which is never too early.
 */
export function lastOccurrenceDay(s: Series): string | null {
  const ends = s.rule.ends;
  if ("never" in ends) return null;
  const { clock, span } = shape(s);
  const lastDayOf = (o: Occurrence) => (o.endDate ? addDays(o.endDate, -1) : zonedParts(new Date(Date.parse(o.endsAt!) - 1), s.timeZone).date);
  if ("until" in ends) return lastDayOf(occurrenceOn(s, ends.until, clock, span));
  let last: Occurrence | null = null;
  for (const o of walk(s)) last = o;
  return last ? lastDayOf(last) : null;
}

/**
 * "This and following" at `key`: the rule for the series before it (null when `key` is the first occurrence) and for
 * the new series that starts there, with a count shared between them and what the start day implied spelled out.
 */
export function splitSeries(s: Series, key: string): { before: Repeat | null; after: Repeat } {
  const { day } = shape(s);
  const rule = withDefaults(s.rule, day);
  const ends = rule.ends;
  if (!("count" in ends)) {
    const after: Repeat = { ...rule, ends };
    return keyDay(s, key) <= day ? { before: null, after } : { before: { ...rule, ends: { until: addDays(keyDay(s, key), -1) } }, after };
  }
  // A counted series shares its count: the occurrences before the key stay, the rest move to the new series.
  const earlier = (o: Occurrence) => (s.allDay ? o.key < key : Date.parse(o.key) < Date.parse(key));
  let index = 0;
  for (const o of walk(s)) {
    if (!earlier(o)) break;
    index++;
  }
  const after: Repeat = { ...rule, ends: { count: Math.max(ends.count - index, 1) } };
  return index === 0 ? { before: null, after } : { before: { ...rule, ends: { count: index } }, after };
}

/**
 * A rule moved with its series from `fromDay` to `toDay` (an occurrence dragged to another day, for all events or this
 * and following): its weekdays shift by as many days, and a monthly day or nth weekday is read from the new day.
 * Daily and yearly rules follow the start on their own.
 */
export function followDay(r: Repeat, fromDay: string, toDay: string): Repeat {
  if (fromDay === toDay) return r;
  if (r.freq === "weekly" && r.days) {
    const shift = (weekday(toDay) - weekday(fromDay) + 7) % 7;
    return { ...r, days: [...new Set(r.days.map((d) => (d + shift) % 7))].sort((a, b) => a - b) };
  }
  if (r.freq === "monthly" && r.monthly) {
    const [y, m, d] = parts(toDay);
    if ("day" in r.monthly) return { ...r, monthly: { day: d } };
    const nth = Math.ceil(d / 7);
    const last = d + 7 > daysIn(y, m);
    return { ...r, monthly: { nth: (r.monthly.nth === -1 && last) || nth > 4 ? -1 : (nth as 1 | 2 | 3 | 4), weekday: weekday(toDay) } };
  }
  return r;
}

const keyDay = (s: Series, key: string) => (s.allDay ? key : zonedParts(new Date(key), s.timeZone).date);

/** Google's Repeat menu for an event starting on `startDay`. */
export function repeatPresets(startDay: string): { label: string; rule: Repeat }[] {
  const [y, m, d] = parts(startDay);
  const wd = weekday(startDay);
  const nth = Math.ceil(d / 7);
  const last = d + 7 > daysIn(y, m);
  const never = { never: true } as const;
  const out: { label: string; rule: Repeat }[] = [
    { label: "Daily", rule: { freq: "daily", interval: 1, ends: never } },
    { label: `Weekly on ${WEEKDAYS[wd]}`, rule: { freq: "weekly", interval: 1, days: [wd], ends: never } },
  ];
  if (nth <= 4) out.push({ label: `Monthly on the ${ORDINALS[nth]} ${WEEKDAYS[wd]}`, rule: { freq: "monthly", interval: 1, monthly: { nth: nth as 1 | 2 | 3 | 4, weekday: wd }, ends: never } });
  if (last) out.push({ label: `Monthly on the last ${WEEKDAYS[wd]}`, rule: { freq: "monthly", interval: 1, monthly: { nth: -1, weekday: wd }, ends: never } });
  out.push(
    { label: `Annually on ${MONTHS[m - 1]} ${d}`, rule: { freq: "yearly", interval: 1, ends: never } },
    { label: "Every weekday (Monday to Friday)", rule: { freq: "weekly", interval: 1, days: [1, 2, 3, 4, 5], ends: never } },
  );
  return out;
}

const list = (words: string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
const shortDate = (day: string) => {
  const [y, m, d] = parts(day);
  return `${MONTHS[m - 1]!.slice(0, 3)} ${d}, ${y}`;
};

/** "Weekly on Tuesday", "Every 2 weeks on Monday and Wednesday, 6 times", "Monthly on the third Tuesday, until Mar 31, 2027". */
export function describeRepeat(rule: Repeat, startDay: string): string {
  const r = withDefaults(rule, startDay);
  const every = (unit: string) => `Every ${r.interval} ${unit}s`;
  let text: string;
  if (r.freq === "daily") {
    text = r.interval === 1 ? "Daily" : every("day");
  } else if (r.freq === "weekly") {
    const days = r.days!;
    const weekdays = days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d));
    text = r.interval === 1 && weekdays ? "Every weekday" : `${r.interval === 1 ? "Weekly" : every("week")} on ${list(days.map((d) => WEEKDAYS[d]!))}`;
  } else if (r.freq === "monthly") {
    const on = r.monthly!;
    text = `${r.interval === 1 ? "Monthly" : every("month")} on ${"day" in on ? `day ${on.day}` : `the ${ORDINALS[on.nth]} ${WEEKDAYS[on.weekday]}`}`;
  } else {
    const [, m, d] = parts(startDay);
    text = `${r.interval === 1 ? "Annually" : every("year")} on ${MONTHS[m - 1]} ${d}`;
  }
  if ("count" in r.ends) text += r.ends.count === 1 ? ", once" : `, ${r.ends.count} times`;
  if ("until" in r.ends) text += `, until ${shortDate(r.ends.until)}`;
  return text;
}
