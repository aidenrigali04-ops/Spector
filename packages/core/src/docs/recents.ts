import { startOfDayBefore } from "../crm/time";

/** The groups the Docs home's recents list is divided into, newest first. */
export type RecentGroup = "today" | "yesterday" | "week" | "month" | "earlier";

export const RECENT_GROUP_LABEL: Record<RecentGroup, string> = {
  today: "Today",
  yesterday: "Yesterday",
  week: "Previous 7 days",
  month: "Previous 30 days",
  earlier: "Earlier",
};

/**
 * Which group a moment falls in, by calendar days in the firm's time zone: yesterday is the day
 * before today (even 40 minutes ago, past midnight), "week" is 2 to 7 days back, "month" 8 to 30.
 * A moment later than now counts as today.
 */
export function recentGroup(at: Date, now: Date, timeZone: string): RecentGroup {
  const since = (days: number) => at.getTime() >= startOfDayBefore(now, days, timeZone).getTime();
  if (since(0)) return "today";
  if (since(1)) return "yesterday";
  if (since(7)) return "week";
  if (since(30)) return "month";
  return "earlier";
}
