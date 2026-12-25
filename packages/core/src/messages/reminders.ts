import { zonedParts, zonedTime } from "../crm/time";
import { scheduleChoices, type ScheduleChoice } from "./schedule";
import { dividerLabel, messageTime } from "./time";

const MINUTE = 60_000;

const inMinutes = (now: Date, minutes: number) => new Date(now.getTime() + minutes * MINUTE).toISOString();

/** Remind me's choices, on the firm's clocks. */
export function reminderChoices(now: Date, timeZone: string): ScheduleChoice[] {
  return [
    { label: "In 20 minutes", at: inMinutes(now, 20) },
    { label: "In 1 hour", at: inMinutes(now, 60) },
    { label: "In 3 hours", at: inMinutes(now, 180) },
    ...scheduleChoices(now, timeZone),
  ];
}

export type StatusLasts = "always" | "half_hour" | "hour" | "four_hours" | "today" | "week";

export const STATUS_LASTS: { value: StatusLasts; label: string }[] = [
  { value: "always", label: "Don’t clear" },
  { value: "half_hour", label: "30 minutes" },
  { value: "hour", label: "1 hour" },
  { value: "four_hours", label: "4 hours" },
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
];

/** When a status set now clears: today's ends at the firm's midnight, this week's when Sunday ends. */
export function statusClearsAt(lasts: StatusLasts, now: Date, timeZone: string): string | null {
  if (lasts === "always") return null;
  if (lasts === "half_hour") return inMinutes(now, 30);
  if (lasts === "hour") return inMinutes(now, 60);
  if (lasts === "four_hours") return inMinutes(now, 240);
  const today = new Date(`${zonedParts(now, timeZone).date}T00:00:00Z`);
  const days = lasts === "today" ? 1 : (8 - today.getUTCDay()) % 7 || 7;
  today.setUTCDate(today.getUTCDate() + days);
  return zonedTime(today.toISOString().slice(0, 10), "00:00", timeZone);
}

/** Statuses a click away, each with how long it usually lasts. */
export const STATUS_PRESETS: { emoji: string; text: string; lasts: StatusLasts }[] = [
  { emoji: "📅", text: "In a meeting", lasts: "hour" },
  { emoji: "🏛️", text: "In court", lasts: "four_hours" },
  { emoji: "🎧", text: "Heads down", lasts: "four_hours" },
  { emoji: "🤒", text: "Out sick", lasts: "today" },
  { emoji: "🌴", text: "On vacation", lasts: "always" },
];

/** "today at 4:10 PM", "tomorrow at 9:00 AM", "Monday, January 4th at 9:00 AM": when something is due, or was. */
export function whenDue(at: string, now: Date, timeZone: string): string {
  const day = dividerLabel(at, now, timeZone);
  const tomorrow = zonedParts(new Date(at), timeZone).date === zonedParts(new Date(now.getTime() + 24 * 60 * MINUTE), timeZone).date;
  const name = day === "Today" || day === "Yesterday" ? day.toLowerCase() : tomorrow ? "tomorrow" : day;
  return `${name} at ${messageTime(at, timeZone)}`;
}
