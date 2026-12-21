import { zonedParts, zonedTime } from "../crm/time";
import { addDays, wallMinutes } from "./week";

/*
 * Editing on the week (M2, Slice 2): the slot under a point, the span a drag covers, and where an event lands
 * when it's moved or resized. Times are read on the firm's clocks; a move keeps the event's real length, across a
 * change of the clocks too.
 */

/** A new event's length when it's made with one click. */
export const DEFAULT_MINUTES = 60;
/** Every drag and drop lands on a 15-minute line. */
export const SNAP = 15;

const DAY_MINUTES = 24 * 60;
const MINUTE = 60_000;

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** The minutes after midnight of the slot under a point `offsetPx` below the day's top, kept inside the day. */
export function slotAt(offsetPx: number, hourPx: number): number {
  const minutes = Math.floor(((offsetPx / hourPx) * 60) / SNAP) * SNAP;
  return Math.min(Math.max(minutes, 0), DAY_MINUTES - SNAP);
}

/** The span a drag from one slot to another covers, both slots included, whichever way it went. */
export function dragSpan(from: number, to: number): { start: number; end: number } {
  const start = Math.min(from, to);
  return { start, end: Math.min(Math.max(from, to) + SNAP, DAY_MINUTES) };
}

/** A day's start and end minutes as moments on the firm's clocks. An end of 24:00 is the next midnight. */
export function timedAt(date: string, start: number, end: number, timeZone: string): { startsAt: string; endsAt: string } {
  const startsAt = zonedTime(date, hhmm(start), timeZone);
  const endsAt = end >= DAY_MINUTES ? zonedTime(addDays(date, 1), "00:00", timeZone) : zonedTime(date, hhmm(end), timeZone);
  // A start in the hour the clocks skip lands on the hour after it, where the end may be too: it keeps its length.
  if (Date.parse(endsAt) <= Date.parse(startsAt)) return { startsAt, endsAt: new Date(Date.parse(startsAt) + (end - start) * 60_000).toISOString() };
  return { startsAt, endsAt };
}

/** An event moved to start at `to`, as long as it was. */
export function moveTimed(e: { startsAt: string; endsAt: string }, to: { date: string; start: number }, timeZone: string): { startsAt: string; endsAt: string } {
  const length = Date.parse(e.endsAt) - Date.parse(e.startsAt);
  const startsAt = zonedTime(to.date, hhmm(to.start), timeZone);
  return { startsAt, endsAt: new Date(Date.parse(startsAt) + length).toISOString() };
}

/** An event with its end moved to `end` minutes on its start's day, one slot after the start at the least. */
export function resizeTimed(e: { startsAt: string; endsAt: string }, end: number, timeZone: string): { startsAt: string; endsAt: string } {
  const at = new Date(e.startsAt);
  const start = wallMinutes(at, timeZone);
  const { endsAt } = timedAt(zonedParts(at, timeZone).date, start, Math.min(Math.max(end, start + SNAP), DAY_MINUTES), timeZone);
  return { startsAt: e.startsAt, endsAt: Date.parse(endsAt) > Date.parse(e.startsAt) ? endsAt : new Date(Date.parse(e.startsAt) + SNAP * MINUTE).toISOString() };
}

/** An all-day event moved by whole days. */
export function moveAllDay(e: { startDate: string; endDate: string }, days: number): { startDate: string; endDate: string } {
  return { startDate: addDays(e.startDate, days), endDate: addDays(e.endDate, days) };
}
