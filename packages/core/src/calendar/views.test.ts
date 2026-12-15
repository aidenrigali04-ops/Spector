import { describe, expect, it } from "vitest";
import { calendarHref, parseCalendarQuery, printHref } from "./query";
import { ownDays, shiftView, VIEW, viewDays, viewLabel, viewsFor, type CalendarView } from "./views";

const TODAY = "2026-12-14";
const ends = (days: string[]) => [days[0], days.at(-1), days.length];

describe("the days a view shows", () => {
  it.each<[CalendarView, string, string, number]>([
    ["day", "2026-12-16", "2026-12-16", 1],
    ["3days", "2026-12-16", "2026-12-18", 3],
    ["4days", "2026-12-16", "2026-12-19", 4],
    ["week", "2026-12-13", "2026-12-19", 7],
    ["year", "2026-01-01", "2026-12-31", 365],
    ["schedule", "2026-12-16", "2027-01-12", 28],
  ])("%s", (view, first, last, count) => {
    expect(ends(viewDays(view, "2026-12-16", 0))).toEqual([first, last, count]);
  });

  it("gives a month the whole weeks it needs, and no more", () => {
    expect(ends(viewDays("month", "2026-12-16", 0))).toEqual(["2026-11-29", "2027-01-02", 35]);
    // February 2026 starts on a Sunday and ends on a Saturday; August 2026 runs into a sixth week.
    expect(ends(viewDays("month", "2026-02-10", 0))).toEqual(["2026-02-01", "2026-02-28", 28]);
    expect(ends(viewDays("month", "2026-08-10", 0))).toEqual(["2026-07-26", "2026-09-05", 42]);
    expect(ends(viewDays("month", "2026-02-10", 1))).toEqual(["2026-01-26", "2026-03-01", 35]);
  });

  it("says which are a month's own", () => {
    const days = viewDays("month", "2026-12-16", 0);
    expect(days[0]).toBe("2026-11-29");
    expect(ownDays("month", "2026-12-16", days)).toHaveLength(31);
    expect(ownDays("week", "2026-12-16", viewDays("week", "2026-12-16", 0))).toHaveLength(7);
  });

  it("counts a leap year's days", () => {
    expect(viewDays("year", "2028-06-01", 0)).toHaveLength(366);
  });
});

describe("previous and next", () => {
  it.each<[CalendarView, string, string]>([
    ["day", "2026-12-15", "2026-12-17"],
    ["3days", "2026-12-13", "2026-12-19"],
    ["4days", "2026-12-12", "2026-12-20"],
    ["week", "2026-12-09", "2026-12-23"],
    ["schedule", "2026-11-18", "2027-01-13"],
    ["month", "2026-11-01", "2027-01-01"],
    ["year", "2025-01-01", "2027-01-01"],
  ])("%s moves by what it shows", (view, before, after) => {
    expect([shiftView(view, "2026-12-16", -1, TODAY), shiftView(view, "2026-12-16", 1, TODAY)]).toEqual([before, after]);
  });

  it("lands on today when a month or a year reaches it", () => {
    expect(shiftView("month", "2026-11-01", 1, TODAY)).toBe(TODAY);
    expect(shiftView("year", "2027-01-01", -1, TODAY)).toBe(TODAY);
  });

  it("goes from the 31st to the next month, not past it", () => {
    expect(shiftView("month", "2027-03-31", 1, TODAY)).toBe("2027-04-01");
  });
});

it.each<[CalendarView, string]>([
  ["day", "December 16, 2026"],
  ["3days", "December 16 – 18, 2026"],
  ["4days", "December 16 – 19, 2026"],
  ["week", "December 13 – 19, 2026"],
  ["month", "December 2026"],
  ["year", "2026"],
  ["schedule", "December 16, 2026 – January 12, 2027"],
])("%s is headed by its range", (view, label) => {
  expect(viewLabel(view, "2026-12-16", 0)).toBe(label);
});

describe("the view menu", () => {
  it("lists a computer's views, and a phone's with 3 days in place of 4", () => {
    expect(viewsFor(false)).toEqual(["day", "week", "month", "year", "schedule", "4days"]);
    expect(viewsFor(true)).toEqual(["schedule", "day", "3days", "week", "month", "year"]);
  });

  it("gives each view in a menu its own key", () => {
    for (const phone of [false, true]) expect(new Set(viewsFor(phone).map((v) => VIEW[v].key)).size).toBe(6);
  });
});

describe("the calendar's address", () => {
  const read = (href: string, home?: CalendarView) => parseCalendarQuery(Object.fromEntries(new URL(href, "http://x.example").searchParams), TODAY, home);

  it("is plain for today's week, and names only what differs", () => {
    const at = { today: TODAY, home: "week" as const };
    expect(calendarHref({ view: "week", date: TODAY }, at)).toBe("/calendar");
    expect(calendarHref({ view: "week", date: "2026-12-23" }, at)).toBe("/calendar?date=2026-12-23");
    expect(calendarHref({ view: "month", date: TODAY }, at)).toBe("/calendar?view=month");
    expect(calendarHref({ view: "month", date: "2027-01-01" }, at)).toBe("/calendar?view=month&date=2027-01-01");
  });

  it("leaves Schedule out on a phone, where the calendar opens on it, and names the week", () => {
    const at = { today: TODAY, home: "schedule" as const };
    expect(calendarHref({ view: "schedule", date: TODAY }, at)).toBe("/calendar");
    expect(calendarHref({ view: "week", date: TODAY }, at)).toBe("/calendar?view=week");
  });

  it("reads back what it wrote, from each home", () => {
    for (const home of ["week", "schedule"] as const)
      for (const view of Object.keys(VIEW) as CalendarView[])
        for (const date of [TODAY, "2027-02-28"]) expect(read(calendarHref({ view, date }, { today: TODAY, home }), home)).toEqual({ view, date });
  });

  it("names the view and the date to print, and reads them back", () => {
    expect(printHref({ view: "month", date: "2026-12-16" })).toBe("/calendar/print?view=month&date=2026-12-16");
    expect(parseCalendarQuery({ view: "month", date: "2026-12-16" }, "2027-01-01")).toEqual({ view: "month", date: "2026-12-16" });
  });

  it("falls back to home and today for a view or a date it can't read", () => {
    expect(read("/calendar?view=fortnight&date=2026-02-30")).toEqual({ view: "week", date: TODAY });
    expect(read("/calendar?view=constructor", "schedule")).toEqual({ view: "schedule", date: TODAY });
  });
});
