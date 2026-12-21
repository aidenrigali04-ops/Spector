import { describe, expect, it } from "vitest";
import { isCalendarDate, openEventOf, openOccurrenceOf, parseCalendarQuery } from "./query";
import { shiftView, viewDays } from "./views";
import { addDays, nowLine, rangeFor, snapMinutes, weekDays, weekLabel } from "./week";

const NY = "America/New_York";

describe("parseCalendarQuery", () => {
  it("reads a real date and the week view", () => {
    expect(parseCalendarQuery({ date: "2026-12-09", view: "week" }, "2026-12-13")).toEqual({ view: "week", date: "2026-12-09" });
  });

  it("falls back to today for a date that isn't one, and to the week for an unknown view", () => {
    for (const date of ["2026-02-30", "soon", "2026-13-01", "", "2026-1-5", ["2026-12-09", "2026-12-10"]]) {
      expect(parseCalendarQuery({ date }, "2026-12-13")).toEqual({ view: "week", date: "2026-12-13" });
    }
    expect(parseCalendarQuery({ view: "secret" }, "2026-12-13").view).toBe("week");
    expect(parseCalendarQuery({}, "2026-12-13")).toEqual({ view: "week", date: "2026-12-13" });
  });

  it("opens a date late in the year 9999 on the last day every view can show", () => {
    for (const view of ["day", "week", "4days", "month", "year", "schedule"] as const) {
      const { date } = parseCalendarQuery({ view, date: "9999-12-31" }, "2026-12-13");
      expect(date).toBe("9999-11-30");
      const days = viewDays(view, date, 0);
      expect(days.every(isCalendarDate)).toBe(true);
      expect(isCalendarDate(shiftView(view, date, 1, "2026-12-13"))).toBe(true);
    }
    expect(parseCalendarQuery({ date: "9999-06-01" }, "2026-12-13").date).toBe("9999-06-01");
  });

  it("reads the event whose card opens with the week, and nothing that isn't an id", () => {
    expect(openEventOf({ event: "5df98d68-5fe1-4223-bb43-d345906442a4" })).toBe("5df98d68-5fe1-4223-bb43-d345906442a4");
    for (const event of [undefined, "", "d1", "5df98d68-5fe1-4223-bb43-d345906442a4'] [x", ["5df98d68-5fe1-4223-bb43-d345906442a4"]]) {
      expect(openEventOf({ event })).toBeNull();
    }
  });

  it("reads the occurrence of a repeating event the address names (`?at=`), as an instant or a date", () => {
    expect(openOccurrenceOf({ at: "2026-12-22T15:00:00.000Z" })).toBe("2026-12-22T15:00:00.000Z");
    expect(openOccurrenceOf({ at: "2026-12-22" })).toBe("2026-12-22");
    for (const at of [undefined, "", "2026-12-22T15:00:00Z", "2026-02-30", "tomorrow", ["2026-12-22"]]) expect(openOccurrenceOf({ at })).toBeNull();
  });

  it("takes Feb 29 in a leap year", () => {
    expect(parseCalendarQuery({ date: "2028-02-29" }, "2026-12-13").date).toBe("2028-02-29");
  });
});

describe("the week", () => {
  it("starts on Sunday or Monday", () => {
    expect(weekDays("2026-12-09", 0)).toEqual(["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"]);
    expect(weekDays("2026-12-09", 1)[0]).toBe("2026-12-07");
    // A Sunday in a Monday week belongs to the week before.
    expect(weekDays("2026-12-13", 1)[0]).toBe("2026-12-07");
  });

  it("spans the new year", () => {
    expect(weekDays("2026-12-31", 0)).toEqual(["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });

  it("moves by days, across a month's end", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });

  it("names its range", () => {
    expect(weekLabel(weekDays("2026-12-09", 0))).toBe("December 6 – 12, 2026");
    expect(weekLabel(weekDays("2026-12-02", 0))).toBe("November 29 – December 5, 2026");
    expect(weekLabel(weekDays("2026-12-31", 0))).toBe("December 27, 2026 – January 2, 2027");
  });

  it("covers its days in the firm's time zone, daylight time or not", () => {
    // Nov 1, 2026 is when New York falls back: the week starts on daylight time and ends on standard time.
    expect(rangeFor(weekDays("2026-11-04", 0), NY)).toEqual({ from: "2026-11-01T04:00:00.000Z", to: "2026-11-08T05:00:00.000Z" });
  });
});

describe("the current time line", () => {
  const days = weekDays("2026-12-09", 0);

  it("sits on today at the minute it is", () => {
    expect(nowLine(new Date("2026-12-09T16:42:00Z"), days, NY)).toEqual({ index: 3, minutes: 11 * 60 + 42 });
  });

  it("uses the firm's day, not UTC's", () => {
    // 2 AM UTC on Dec 13 is still Dec 12 in New York.
    expect(nowLine(new Date("2026-12-13T02:00:00Z"), days, NY)).toEqual({ index: 6, minutes: 21 * 60 });
  });

  it("isn't drawn outside the week", () => {
    expect(nowLine(new Date("2026-12-14T16:00:00Z"), days, NY)).toBeNull();
  });
});

describe("snapping", () => {
  it("rounds to the nearest 15 minutes", () => {
    expect(snapMinutes(52)).toBe(45);
    expect(snapMinutes(53)).toBe(60);
    expect(snapMinutes(0)).toBe(0);
    expect(snapMinutes(37, 30)).toBe(30);
  });
});
