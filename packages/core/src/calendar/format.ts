/*
 * How the calendar writes times: the gutter's hours, an event's span ("9:30 – 10 AM"), the zone's short name,
 * and the mini month's grid.
 */
import { zonedParts } from "../crm/time";
import { addDays, weekDays, type WeekStart } from "./week";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** How a member reads times: "12" is "1:30 PM", "24" is "13:30". */
export type Clock = "12" | "24";

function clock(minutes: number, hours: Clock = "12"): { text: string; meridiem: "AM" | "PM" | "" } {
  const hour = Math.floor(minutes / 60) % 24;
  const minute = minutes % 60;
  if (hours === "24") return { text: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`, meridiem: "" };
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return { text: minute ? `${h12}:${String(minute).padStart(2, "0")}` : String(h12), meridiem: hour < 12 ? "AM" : "PM" };
}

const joined = (c: { text: string; meridiem: string }) => (c.meridiem ? `${c.text} ${c.meridiem}` : c.text);

/** An hour down the gutter, from minutes after midnight: "12 AM", "1 PM"; on a 24 hour clock "00:00", "13:00". */
export function clockLabel(minutes: number, hours: Clock = "12"): string {
  return joined(clock(minutes, hours));
}

const wall = (at: string, timeZone: string) => {
  const [h, m] = zonedParts(new Date(at), timeZone).time.split(":").map(Number) as [number, number];
  return h * 60 + m;
};

/** An event's span on the given zone's clocks, as short as it reads: "9:30 – 10 AM", "11 AM – 12:30 PM", "09:30 – 10:00". */
export function timeRange(startsAt: string, endsAt: string, timeZone: string, hours: Clock = "12"): string {
  const a = clock(wall(startsAt, timeZone), hours);
  const b = clock(wall(endsAt, timeZone), hours);
  if (hours === "24") return `${a.text} – ${b.text}`;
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

/** "Fri, Dec 25". */
export function shortDay(date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return `${WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]!.slice(0, 3)}, ${MONTHS[month - 1]!.slice(0, 3)} ${day}`;
}

/** "December 29, 2026". */
export function fullDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/** When an event is, as its card says it: "Wednesday, December 16 · 9:30 – 10:30 AM", or both days when it runs past midnight. */
export function eventWhen(
  event: { allDay: boolean; startsAt: string | null; endsAt: string | null; startDate: string | null; endDate: string | null },
  timeZone: string,
  hours: Clock = "12",
): string {
  if (event.allDay) {
    const last = addDays(event.endDate!, -1);
    return last > event.startDate! ? `${longDay(event.startDate!)} – ${longDay(last)}` : longDay(event.startDate!);
  }
  const startsAt = event.startsAt!;
  const endsAt = event.endsAt!;
  const first = zonedParts(new Date(startsAt), timeZone).date;
  // An event ending at midnight ends on its own day.
  const last = zonedParts(new Date(Date.parse(endsAt) - 1), timeZone).date;
  if (first === last) return `${longDay(first)} · ${timeRange(startsAt, endsAt, timeZone, hours)}`;
  const at = (iso: string) => clockLabel(wall(iso, timeZone), hours);
  return `${longDay(first)}, ${at(startsAt)} – ${longDay(zonedParts(new Date(endsAt), timeZone).date)}, ${at(endsAt)}`;
}

/** A zone's city, as people say it: "America/New_York" is "New York". */
export function zoneCity(timeZone: string): string {
  return timeZone.split("/").at(-1)!.replaceAll("_", " ");
}
