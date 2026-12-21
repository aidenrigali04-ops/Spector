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
