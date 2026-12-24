import { addDays, suggestSlots, zonedParts, zonedTime, type DayOf } from "@spector/core";
import type { Now } from "./dates";
import type { DayCheck } from "./warn";

/*
 * A time in the sentence against the calendars of whoever it's for: whether anyone is busy then, and when that day
 * would do instead. The calendar answers with when people are busy and never with what (calendar/actions.ts, findTime).
 */

export type PersonDay = DayOf & { id: string };

export interface DayReading {
  /** How long it takes. */
  minutes: number;
  /** The clock the member's calendar runs on. */
  timeZone: string;
  now: Now;
  /** The member's own id: "You", not their name. */
  you: string | null;
}

const minutesInto = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** The times that day everyone could do, in order, none of them gone by. */
function freeOn(date: string, people: readonly PersonDay[], r: DayReading): string[] {
  if (date < r.now.date) return [];
  const after = date === r.now.date ? zonedTime(r.now.date, r.now.time, r.timeZone) : undefined;
  const people_ = people.map((p) => ({ hours: p.hours, busy: p.busy }));
  return suggestSlots({ day: date, timeZone: r.timeZone, length: r.minutes, people: people_, after, count: 48 }).map((s) => zonedParts(new Date(s.startsAt), r.timeZone).time);
}

/** One time on one day, against everyone it's for. */
export function dayCheckOf(date: string, time: string, people: readonly PersonDay[], r: DayReading): DayCheck {
  const from = Date.parse(zonedTime(date, time, r.timeZone));
  const to = from + r.minutes * 60_000;
  // Whoever is held up the longest.
  const clash = people
    .flatMap((p) => p.busy.filter((b) => Date.parse(b.from) < to && Date.parse(b.to) > from).map((b) => ({ p, b })))
    .sort((a, b) => Number(b.b.away) - Number(a.b.away) || Date.parse(b.b.to) - Date.parse(a.b.to))[0];
  const end = clash ? zonedParts(new Date(clash.b.to), r.timeZone) : null;
  const asked = minutesInto(time);
  return {
    busy: clash && end ? { name: clash.p.id === r.you ? "You" : clash.p.name, until: end.date === date ? end.time : null, away: clash.b.away } : null,
    free: freeOn(date, people, r)
      .sort((a, b) => Math.abs(minutesInto(a) - asked) - Math.abs(minutesInto(b) - asked) || a.localeCompare(b))
      .slice(0, 3),
  };
}

/** From here on, today is over for anything that hasn't been booked. */
const DAY_ENDS = "17:00";

/** The days a time is offered on: three working days, from today while there is some of it left. */
export function daysAhead(now: Now): string[] {
  const days: string[] = [];
  for (let day = now.time < DAY_ENDS ? now.date : addDays(now.date, 1); days.length < 3; day = addDays(day, 1)) if (![0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay())) days.push(day);
  return days;
}

/** A time each morning and afternoon that everyone could do. */
export function openTimes(days: readonly { date: string; people: readonly PersonDay[] }[], r: DayReading): { date: string; time: string; note: string }[] {
  return days.flatMap(({ date, people }) => {
    const free = freeOn(date, people, r);
    const picked = [free.find((t) => t < "12:00"), free.find((t) => t >= "13:00")].filter((t) => t !== undefined);
    return picked.map((time) => ({ date, time, note: people.length > 2 ? "Everyone's free" : people.length === 2 ? "You're both free" : "You're free" }));
  });
}
