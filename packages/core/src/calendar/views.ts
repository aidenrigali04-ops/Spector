/*
 * The calendar's views: what each is called, its key, the days it shows, how Previous and Next move it, and its
 * heading (M2, Slice 5a). Day, 3 days, 4 days and Week are the same grid with more or fewer columns.
 */
import { fullDate, monthGrid, monthLabel, shiftMonth } from "./format";
import { addDays, weekDays, weekLabel, type WeekStart } from "./week";

export type CalendarView = "day" | "3days" | "4days" | "week" | "month" | "year" | "schedule";

/** Each view: its name in the menu, its key, and what Previous and Next move by. */
export const VIEW: Record<CalendarView, { label: string; key: string; step: string }> = {
  day: { label: "Day", key: "d", step: "day" },
  "3days": { label: "3 days", key: "x", step: "3 days" },
  "4days": { label: "4 days", key: "x", step: "4 days" },
  week: { label: "Week", key: "w", step: "week" },
  month: { label: "Month", key: "m", step: "month" },
  year: { label: "Year", key: "y", step: "year" },
  schedule: { label: "Schedule", key: "a", step: "4 weeks" },
};

const COMPUTER: readonly CalendarView[] = ["day", "week", "month", "year", "schedule", "4days"];
const PHONE: readonly CalendarView[] = ["schedule", "day", "3days", "week", "month", "year"];

/** The view menu's views, in order: a phone's narrow screen takes 3 days where a computer takes 4. */
export function viewsFor(phone: boolean): readonly CalendarView[] {
  return phone ? PHONE : COMPUTER;
}

/** How many days each view that counts them from its date shows. */
const SPAN = { day: 1, "3days": 3, "4days": 4, schedule: 28 } as const;
const spanOf = (view: CalendarView): number | null => (view in SPAN ? SPAN[view as keyof typeof SPAN] : null);

const run = (first: string, days: number) => Array.from({ length: days }, (_, i) => addDays(first, i));

/** The dates on screen. A month's are the whole weeks it needs; a year's are its own days. */
export function viewDays(view: CalendarView, date: string, weekStart: WeekStart): string[] {
  const span = spanOf(view);
  if (span) return run(date, span);
  if (view === "week") return weekDays(date, weekStart);
  if (view === "month") {
    const month = date.slice(0, 7);
    return monthGrid(date, weekStart)
      .filter((week) => week.some((day) => day.startsWith(month)))
      .flat();
  }
  const year = Number(date.slice(0, 4));
  const days = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000;
  return run(`${date.slice(0, 4)}-01-01`, days);
}

/** The days that are the view's own: a month's without its neighbours'. */
export function ownDays(view: CalendarView, date: string, days: string[]): string[] {
  return view === "month" ? days.filter((d) => d.startsWith(date.slice(0, 7))) : days;
}

/** The date Previous (-1) or Next (1) goes to. A month or a year lands on today when it reaches it, else on its 1st. */
export function shiftView(view: CalendarView, date: string, by: 1 | -1, today: string): string {
  return lastDay(shifted(view, date, by, today));
}

/**
 * The last day the calendar opens on: every view of it ends inside the year 9999 (December's month grid, and four
 * weeks of Schedule, would run into a year a date can't be written in).
 */
export const LAST_CALENDAR_DATE = "9999-11-30";

/** A day, no later than the last the calendar opens on. */
export const lastDay = (date: string): string => (date > LAST_CALENDAR_DATE ? LAST_CALENDAR_DATE : date);

function shifted(view: CalendarView, date: string, by: 1 | -1, today: string): string {
  const span = spanOf(view) ?? (view === "week" ? 7 : null);
  if (span) return addDays(date, by * span);
  if (view === "month") {
    const first = shiftMonth(date, by);
    return today.startsWith(first.slice(0, 7)) ? today : first;
  }
  const year = String(Number(date.slice(0, 4)) + by).padStart(4, "0");
  // Past 9999 there's no year to write: "10000-01-01" sorts before the last day, so it's caught here.
  if (year.length > 4) return LAST_CALENDAR_DATE;
  return today.startsWith(year) ? today : `${year}-01-01`;
}

/** The heading: "December 16, 2026", "December 13 – 19, 2026", "December 2026" or "2026". */
export function viewLabel(view: CalendarView, date: string, weekStart: WeekStart): string {
  if (view === "day") return fullDate(date);
  if (view === "month") return monthLabel(date);
  if (view === "year") return date.slice(0, 4);
  return weekLabel(viewDays(view, date, weekStart));
}
