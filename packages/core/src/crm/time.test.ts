import { describe, expect, it } from "vitest";
import { calendarDate, dueLabel, exactTime, monthHeading, relativeTime, yearDate, zonedParts, zonedTime } from "./time";

const NY = "America/New_York";
/** 10:00 AM on Monday, December 7, 2026, in New York. */
const now = new Date("2026-12-07T15:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe("relativeTime", () => {
  it("says Just now for the last minute", () => {
    expect(relativeTime(ago(20_000), now, NY)).toBe("Just now");
    expect(relativeTime(new Date(now.getTime() + 20_000), now, NY)).toBe("Just now");
  });

  it("counts minutes, then hours while it's still the same day there", () => {
    expect(relativeTime(ago(MINUTE), now, NY)).toBe("1 minute ago");
    expect(relativeTime(ago(5 * MINUTE), now, NY)).toBe("5 minutes ago");
    expect(relativeTime(ago(59 * MINUTE), now, NY)).toBe("59 minutes ago");
    expect(relativeTime(ago(HOUR), now, NY)).toBe("1 hour ago");
    expect(relativeTime(ago(2 * HOUR + 40 * MINUTE), now, NY)).toBe("2 hours ago");
    expect(relativeTime(ago(9 * HOUR), now, NY)).toBe("9 hours ago");
  });

  it("says Yesterday for the day before, in the firm's time zone", () => {
    expect(relativeTime(ago(11 * HOUR), now, NY)).toBe("Yesterday");
    expect(relativeTime(ago(30 * HOUR), now, NY)).toBe("Yesterday");
  });

  it("dates anything older by the firm's calendar: a call at 2026-12-05T04:30Z was on December 4 in New York", () => {
    const call = new Date("2026-12-05T04:30:00Z");
    expect(relativeTime(call, now, NY)).toBe("Dec 4");
    expect(relativeTime(call, now, "UTC")).toBe("Dec 5");
    expect(relativeTime(new Date("2024-03-12T15:00:00Z"), now, NY)).toBe("Mar 2024");
  });

  it("keeps the day for recent dates across New Year, and for anything earlier this year", () => {
    const january = new Date("2027-01-04T15:00:00Z");
    expect(relativeTime(new Date("2026-12-30T17:00:00Z"), january, NY)).toBe("Dec 30");
    expect(relativeTime(new Date("2026-06-15T16:00:00Z"), january, NY)).toBe("Jun 2026");
    expect(relativeTime(new Date("2026-02-10T16:00:00Z"), now, NY)).toBe("Feb 10");
  });

  it("shows a time still to come as its date", () => {
    expect(relativeTime(new Date("2026-12-09T22:00:00Z"), now, NY)).toBe("Dec 9");
  });
});

describe("exactTime", () => {
  it("is the full date and time in the firm's time zone, with plain spaces", () => {
    expect(exactTime(new Date("2026-12-05T04:30:00Z"), NY)).toBe("Dec 4, 2026, 11:30 PM");
    expect(exactTime(new Date("2026-07-01T13:05:00Z"), NY)).toBe("Jul 1, 2026, 9:05 AM");
  });
});

describe("yearDate", () => {
  it("leaves out this year and gives any other, in the firm's time zone", () => {
    expect(yearDate(new Date("2026-12-05T15:00:00Z"), now, NY)).toBe("Dec 5");
    expect(yearDate(new Date("2027-03-07T15:00:00Z"), now, NY)).toBe("Mar 7, 2027");
    expect(yearDate(new Date("2025-12-31T15:00:00Z"), now, NY)).toBe("Dec 31, 2025");
    // 11:30 PM on Dec 31 in New York is still this year there, though not in UTC.
    expect(yearDate(new Date("2027-01-01T04:30:00Z"), now, NY)).toBe("Dec 31");
  });
});

describe("calendarDate", () => {
  it("is the day in the firm's time zone", () => {
    expect(calendarDate(new Date("2026-12-05T04:30:00Z"), NY)).toBe("Dec 4, 2026");
    expect(calendarDate(new Date("2021-03-15T14:00:00Z"), NY)).toBe("Mar 15, 2021");
  });
});

describe("monthHeading", () => {
  it("names the month in the firm's time zone", () => {
    expect(monthHeading(new Date("2026-12-02T22:30:00Z"), NY)).toBe("December 2026");
    // 11:30 pm on November 30 in New York is still November there.
    expect(monthHeading(new Date("2026-12-01T04:30:00Z"), NY)).toBe("November 2026");
    expect(monthHeading(new Date("2026-12-01T04:30:00Z"), "UTC")).toBe("December 2026");
  });
});

describe("dueLabel", () => {
  const at = (iso: string) => new Date(iso);

  it("says today and tomorrow in the firm's time zone", () => {
    // 5:00 pm today in New York.
    expect(dueLabel(at("2026-12-07T22:00:00Z"), now, NY)).toEqual({ text: "Due today", overdue: false });
    // 11:30 pm tonight in New York is still today there, though it is tomorrow in UTC.
    expect(dueLabel(at("2026-12-08T04:30:00Z"), now, NY)).toEqual({ text: "Due today", overdue: false });
    expect(dueLabel(at("2026-12-08T22:00:00Z"), now, NY)).toEqual({ text: "Due tomorrow", overdue: false });
  });

  it("gives the day for later dates, with the year when it is far off", () => {
    expect(dueLabel(at("2026-12-09T22:00:00Z"), now, NY)).toEqual({ text: "Due Dec 9", overdue: false });
    expect(dueLabel(at("2027-01-04T22:00:00Z"), now, NY)).toEqual({ text: "Due Jan 4", overdue: false });
    expect(dueLabel(at("2028-03-15T22:00:00Z"), now, NY)).toEqual({ text: "Due Mar 15, 2028", overdue: false });
  });

  it("marks a task overdue once its time has passed, as the index counts it", () => {
    expect(dueLabel(at("2026-12-04T22:00:00Z"), now, NY)).toEqual({ text: "Overdue, due Dec 4", overdue: true });
    // 9:00 am today, an hour ago.
    expect(dueLabel(at("2026-12-07T14:00:00Z"), now, NY)).toEqual({ text: "Overdue, due today", overdue: true });
    expect(dueLabel(at("2025-11-03T22:00:00Z"), now, NY)).toEqual({ text: "Overdue, due Nov 3, 2025", overdue: true });
  });
});

describe("zonedTime and zonedParts", () => {
  it("a date and time in the firm's zone is that moment, in winter and in summer", () => {
    expect(zonedTime("2026-12-07", "14:30", NY)).toBe("2026-12-07T19:30:00.000Z");
    expect(zonedTime("2026-07-07", "14:30", NY)).toBe("2026-07-07T18:30:00.000Z");
    expect(zonedTime("2026-12-07", "14:30", "America/Los_Angeles")).toBe("2026-12-07T22:30:00.000Z");
  });

  it("a time the clocks skip moves forward, and a time they repeat is the first", () => {
    // March 8, 2026: 2:00 AM becomes 3:00 AM in New York, so 2:30 is read as 3:30.
    expect(zonedTime("2026-03-08", "02:30", NY)).toBe("2026-03-08T07:30:00.000Z");
    // November 1, 2026: 1:30 AM happens twice; the first is daylight time.
    expect(zonedTime("2026-11-01", "01:30", NY)).toBe("2026-11-01T05:30:00.000Z");
  });

  it("zonedParts reads a moment as the firm's date and time", () => {
    expect(zonedParts(new Date("2026-12-08T03:15:00Z"), NY)).toEqual({ date: "2026-12-07", time: "22:15" });
    expect(zonedParts(new Date(zonedTime("2026-07-04", "09:05", NY)), NY)).toEqual({ date: "2026-07-04", time: "09:05" });
  });
});
