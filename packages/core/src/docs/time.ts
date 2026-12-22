/**
 * The time of day, "10:42 AM", in the firm's time zone rather than the computer's: how Docs says
 * when something was saved today, and when a newer revision was saved.
 */
export function clockTime(at: Date, timeZone: string): string {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).formatToParts(at))
    p[part.type] = part.value;
  return `${p.hour}:${p.minute} ${p.dayPeriod}`;
}

/**
 * When something was kept, in the firm's time zone: the time of day today ("10:42 AM"), and the date with it on any
 * other day ("Dec 3, 10:42 AM"; the year too when it isn't this one).
 */
export function keptTime(at: Date, timeZone: string, now: Date = new Date()): string {
  const day = (d: Date) =>
    new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "short", day: "numeric" })
      .formatToParts(d)
      .reduce<Record<string, string>>((p, part) => ({ ...p, [part.type]: part.value }), {});
  const then = day(at);
  const today = day(now);
  const time = clockTime(at, timeZone);
  if (then.year === today.year && then.month === today.month && then.day === today.day) return time;
  const date =
    then.year === today.year
      ? `${then.month} ${then.day}`
      : `${then.month} ${then.day}, ${then.year}`;
  return `${date}, ${time}`;
}

/** A day's parts in the firm's time zone: its year, month (long) and day. */
function dayParts(at: Date, timeZone: string): { year: string; month: string; day: string } {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "long", day: "numeric" }).formatToParts(at))
    p[part.type] = part.value;
  return { year: p.year!, month: p.month!, day: p.day! };
}

/**
 * The day a version list groups under, as Google Docs heads them: "Today", "Yesterday", "December 20", and the year
 * too when it isn't this one ("December 20, 2025").
 */
export function dayLabel(at: Date, timeZone: string, now: Date = new Date()): string {
  const then = dayParts(at, timeZone);
  const same = (d: { year: string; month: string; day: string }) =>
    d.year === then.year && d.month === then.month && d.day === then.day;
  if (same(dayParts(now, timeZone))) return "Today";
  if (same(dayParts(new Date(now.getTime() - 86_400_000), timeZone))) return "Yesterday";
  return then.year === dayParts(now, timeZone).year ? `${then.month} ${then.day}` : `${then.month} ${then.day}, ${then.year}`;
}

/** A version's time in full, as Google Docs names one: "December 22, 2:04 PM" (with the year when it isn't this one). */
export function versionTime(at: Date, timeZone: string, now: Date = new Date()): string {
  const then = dayParts(at, timeZone);
  const date =
    then.year === dayParts(now, timeZone).year ? `${then.month} ${then.day}` : `${then.month} ${then.day}, ${then.year}`;
  return `${date}, ${clockTime(at, timeZone)}`;
}
