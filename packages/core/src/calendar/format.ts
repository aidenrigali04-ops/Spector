/*
 * How the calendar writes times: the gutter's hours, an event's span ("9:30 – 10 AM"), the zone's short name,
 * and the mini month's grid.
 */
import { zonedParts } from "../crm/time";
import { addDays, weekDays, type WeekStart } from "./week";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function clock(minutes: number): { text: string; meridiem: "AM" | "PM" } {
  const hour = Math.floor(minutes / 60) % 24;
  const minute = minutes % 60;
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return { text: minute ? `${h12}:${String(minute).padStart(2, "0")}` : String(h12), meridiem: hour < 12 ? "AM" : "PM" };
}

/** An hour down the gutter, from minutes after midnight: "12 AM", "1 PM". */
export function clockLabel(minutes: number): string {
  const c = clock(minutes);
  return `${c.text} ${c.meridiem}`;
}

const wall = (at: string, timeZone: string) => {
  const [h, m] = zonedParts(new Date(at), timeZone).time.split(":").map(Number) as [number, number];
  return h * 60 + m;
};

/** An event's span on the given zone's clocks, as short as it reads: "9:30 – 10 AM", "11 AM – 12:30 PM". */
export function timeRange(startsAt: string, endsAt: string, timeZone: string): string {
  const a = clock(wall(startsAt, timeZone));
  const b = clock(wall(endsAt, timeZone));
  return a.meridiem === b.meridiem ? `${a.text} – ${b.text} ${b.meridiem}` : `${a.text} ${a.meridiem} – ${b.text} ${b.meridiem}`;
}

/** The zone's short name at noon on a day: "EST", "EDT". */
export function zoneLabel(date: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" }).formatToParts(new Date(`${date}T12:00:00Z`));
  return parts.find((p) => p.type === "timeZoneName")?.value ?? timeZone;
}

/** "December 2026". */
export function monthLabel(date: string): string {
  const [year, month] = date.split("-").map(Number) as [number, number];
  return `${MONTHS[month - 1]} ${year}`;
}

/** The 1st of the month `by` months from `date`'s. */
export function shiftMonth(date: string, by: number): string {
  const [year, month] = date.split("-").map(Number) as [number, number];
  const at = new Date(Date.UTC(year, month - 1 + by, 1));
  return at.toISOString().slice(0, 10);
}

/** Six weeks of dates, from the week holding the month's 1st: the mini month's cells. */
export function monthGrid(date: string, weekStart: WeekStart): string[][] {
  const first = weekDays(shiftMonth(date, 0), weekStart)[0]!;
  return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(first, w * 7 + d)));
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Wednesday, December 16". */
export function longDay(date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return `${WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]}, ${MONTHS[month - 1]} ${day}`;
}

/** "December 29, 2026". */
export function fullDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}
