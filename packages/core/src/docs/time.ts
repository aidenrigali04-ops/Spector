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
