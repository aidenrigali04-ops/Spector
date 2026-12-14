/*
 * The calendar's URL: which view and which date. A hand-edited URL never breaks the page; anything it
 * can't read falls back to today's week.
 */

export type CalendarView = "week";

export interface CalendarQuery {
  view: CalendarView;
  /** YYYY-MM-DD: a day in the range on screen. */
  date: string;
}

const VIEWS: readonly CalendarView[] = ["week"];

/** Whether text is a real date written YYYY-MM-DD: 2026-02-30 isn't. */
export function isCalendarDate(text: unknown): text is string {
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [year, month, day] = text.split("-").map(Number) as [number, number, number];
  const at = new Date(Date.UTC(year, month - 1, day));
  return at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === day;
}

export function parseCalendarQuery(params: Record<string, string | string[] | undefined>, today: string): CalendarQuery {
  const view = VIEWS.find((v) => v === params.view) ?? "week";
  return { view, date: isCalendarDate(params.date) ? params.date : today };
}
