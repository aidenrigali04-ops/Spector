import { zonedParts, zonedTime } from "../crm/time";

export interface ScheduleChoice {
  label: string;
  at: string;
}

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Send's quick choices, on the firm's clocks: tomorrow at 9:00 AM, and Monday's when that's another day. */
export function scheduleChoices(now: Date, timeZone: string): ScheduleChoice[] {
  const today = zonedParts(now, timeZone).date;
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const toMonday = (8 - weekday) % 7 || 7;
  const out = [{ label: "Tomorrow at 9:00 AM", at: zonedTime(addDays(today, 1), "09:00", timeZone) }];
  if (toMonday !== 1) out.push({ label: "Next Monday at 9:00 AM", at: zonedTime(addDays(today, toMonday), "09:00", timeZone) });
  return out;
}
