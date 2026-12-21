import { describe, expect, it } from "vitest";
import { clockLabel, eventWhen, fullDate, longDay, monthGrid, monthLabel, shiftMonth, shortDay, timeRange, zoneCity, zoneLabel } from "./format";

const NY = "America/New_York";

describe("clockLabel", () => {
  it("names the hours down the gutter", () => {
    expect([0, 60, 11 * 60, 12 * 60, 13 * 60, 23 * 60].map((m) => clockLabel(m))).toEqual(["12 AM", "1 AM", "11 AM", "12 PM", "1 PM", "11 PM"]);
  });
});

describe("timeRange", () => {
  it("keeps one AM or PM when both ends share it, and drops :00", () => {
    expect(timeRange("2026-12-09T14:30:00Z", "2026-12-09T15:00:00Z", NY)).toBe("9:30 – 10 AM");
    expect(timeRange("2026-12-09T19:00:00Z", "2026-12-09T20:30:00Z", NY)).toBe("2 – 3:30 PM");
  });

  it("names both when they differ", () => {
    expect(timeRange("2026-12-09T16:00:00Z", "2026-12-09T17:30:00Z", NY)).toBe("11 AM – 12:30 PM");
  });

  it("reads the time zone it's given", () => {
    expect(timeRange("2026-12-09T16:00:00Z", "2026-12-09T17:00:00Z", "America/Chicago")).toBe("10 – 11 AM");
  });
});

describe("zoneLabel", () => {
  it("is the zone's short name on that day", () => {
    expect(zoneLabel("2026-12-09", NY)).toBe("EST");
    expect(zoneLabel("2026-07-09", NY)).toBe("EDT");
  });
});

describe("the mini month", () => {
  it("is six weeks from the week holding the 1st", () => {
    const grid = monthGrid("2026-12-13", 0);
    expect(grid).toHaveLength(6);
    expect(grid.every((w) => w.length === 7)).toBe(true);
    expect(grid[0]![0]).toBe("2026-11-29");
    expect(grid[0]![2]).toBe("2026-12-01");
    expect(grid[5]![6]).toBe("2027-01-09");
  });

  it("starts the weeks on Monday when asked", () => {
    expect(monthGrid("2026-12-13", 1)[0]![0]).toBe("2026-11-30");
  });

  it("is labelled, and moves a month at a time from the 1st", () => {
    expect(monthLabel("2026-12-13")).toBe("December 2026");
    expect(shiftMonth("2026-12-13", 1)).toBe("2027-01-01");
    expect(shiftMonth("2026-03-31", -1)).toBe("2026-02-01");
  });
});

describe("day names", () => {
  it("says a day of the week in full, and a date with its year", () => {
    expect(longDay("2026-12-16")).toBe("Wednesday, December 16");
    expect(longDay("2027-01-03")).toBe("Sunday, January 3");
    expect(shortDay("2026-12-25")).toBe("Fri, Dec 25");
    expect(shortDay("2027-01-03")).toBe("Sun, Jan 3");
    expect(fullDate("2026-12-29")).toBe("December 29, 2026");
  });
});

describe("eventWhen", () => {
  const timed = (startsAt: string, endsAt: string) => ({ allDay: false, startsAt, endsAt, startDate: null, endDate: null });
  const allDay = (startDate: string, endDate: string) => ({ allDay: true, startsAt: null, endsAt: null, startDate, endDate });

  it("names the day, then the span, for an event within a day", () => {
    expect(eventWhen(timed("2026-12-16T14:30:00Z", "2026-12-16T15:30:00Z"), NY)).toBe("Wednesday, December 16 · 9:30 – 10:30 AM");
  });

  it("keeps an event ending at midnight on its own day", () => {
    expect(eventWhen(timed("2026-12-17T04:00:00Z", "2026-12-17T05:00:00Z"), NY)).toBe("Wednesday, December 16 · 11 PM – 12 AM");
  });

  it("names both days for an event that runs past midnight", () => {
    expect(eventWhen(timed("2026-12-17T04:00:00Z", "2026-12-17T06:00:00Z"), NY)).toBe("Wednesday, December 16, 11 PM – Thursday, December 17, 1 AM");
  });

  it("names the day of a one-day all-day event, and the first and last of a longer one", () => {
    expect(eventWhen(allDay("2026-12-16", "2026-12-17"), NY)).toBe("Wednesday, December 16");
    expect(eventWhen(allDay("2026-12-18", "2026-12-22"), NY)).toBe("Friday, December 18 – Monday, December 21");
  });
});

describe("zoneCity", () => {
  it("is the zone's city, as people say it", () => {
    expect(zoneCity("America/Chicago")).toBe("Chicago");
    expect(zoneCity("America/New_York")).toBe("New York");
    expect(zoneCity("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
    expect(zoneCity("UTC")).toBe("UTC");
  });
});
