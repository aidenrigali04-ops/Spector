/** Plain calendar days ("2026-12-22"), read and written without a time zone. */

const parse = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
};
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Today where the reader is. */
export function localToday(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function addDays(day: string, n: number): string {
  const d = parse(day);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}

/** The nearest day courts are open at or after a day `n` from `day` (before it when `n` is negative). */
export function workday(day: string, n: number): string {
  let d = addDays(day, n);
  while ([0, 6].includes(weekday(d)) || isHoliday(d)) d = addDays(d, n < 0 ? -1 : 1);
  return d;
}

/** A federal holiday, or the weekday it's observed on: no court takes a filing then, so nothing in the sample lands there. */
export function isHoliday(day: string): boolean {
  const w = weekday(day);
  const [, m, d] = day.split("-").map(Number) as [number, number, number];
  const nth = Math.ceil(d / 7);
  if (w === 1 && ((m === 1 && nth === 3) || (m === 2 && nth === 3) || (m === 5 && d > 24) || (m === 9 && nth === 1) || (m === 10 && nth === 2))) return true;
  if (w === 4 && m === 11 && nth === 4) return true;
  const fixed = (x: string) => ["01-01", "06-19", "07-04", "11-11", "12-25"].includes(x.slice(5));
  return fixed(day) || (w === 5 && fixed(addDays(day, 1))) || (w === 1 && fixed(addDays(day, -1)));
}

export const weekday = (day: string) => parse(day).getUTCDay();
export const weekStart = (day: string) => addDays(day, -weekday(day));
export const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000);

const fmt = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o });
  return (day: string) => f.format(parse(day));
};
export const longDate = fmt({ year: "numeric", month: "long", day: "numeric" });
export const shortDate = fmt({ month: "short", day: "numeric" });
export const dateWithYear = fmt({ year: "numeric", month: "short", day: "numeric" });
export const weekdayName = fmt({ weekday: "short" });
export const dayName = fmt({ weekday: "long" });
export const weekdayDate = fmt({ weekday: "long", month: "long", day: "numeric" });
export const monthName = fmt({ month: "long", year: "numeric" });
export const dayNumber = (day: string) => Number(day.slice(8));

/** "Today", "Yesterday", "Tomorrow", else "Dec 18". */
export function nearDate(day: string, today: string): string {
  const n = daysBetween(today, day);
  return n === 0 ? "Today" : n === -1 ? "Yesterday" : n === 1 ? "Tomorrow" : shortDate(day);
}

export function clock(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h % 12 === 0 ? 12 : h % 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

export const money = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: Number.isInteger(n) ? 0 : 2 });
