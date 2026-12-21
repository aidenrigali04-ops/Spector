import { describe, expect, it } from "vitest";
import { clockLabel, eventWhen, timeRange } from "./format";
import { calendarPrefs, parseCalendarPrefs, secondZoneHour } from "./preferences";

describe("calendar preferences", () => {
  it("are the defaults on the firm's zone until a member saves any", () => {
    expect(calendarPrefs(null, "America/New_York")).toEqual({
      weekStart: 0,
      clock: "12",
      timeZone: "America/New_York",
      ownTimeZone: null,
      firmTimeZone: "America/New_York",
      secondTimeZone: null,
    });
  });

  it("use the member's own zone, and drop a second zone that is the first", () => {
    const row = { week_start: 1, clock: "24", time_zone: "Europe/London", second_time_zone: "America/New_York" };
    expect(calendarPrefs(row, "America/New_York")).toMatchObject({ weekStart: 1, clock: "24", timeZone: "Europe/London", secondTimeZone: "America/New_York" });
    expect(calendarPrefs({ ...row, second_time_zone: "Europe/London" }, "America/New_York").secondTimeZone).toBeNull();
  });
});

describe("a 24 hour clock", () => {
  it("writes hours and spans without AM or PM", () => {
    expect(clockLabel(0, "24")).toBe("00:00");
    expect(clockLabel(13 * 60 + 30, "24")).toBe("13:30");
    expect(timeRange("2026-12-16T14:30:00Z", "2026-12-16T16:00:00Z", "America/New_York", "24")).toBe("09:30 – 11:00");
    expect(eventWhen({ allDay: false, startsAt: "2026-12-16T14:30:00Z", endsAt: "2026-12-16T16:00:00Z", startDate: null, endDate: null }, "America/New_York", "24")).toBe(
      "Wednesday, December 16 · 09:30 – 11:00",
    );
  });

  it("leaves the 12 hour clock as it was", () => {
    expect(clockLabel(13 * 60)).toBe("1 PM");
    expect(timeRange("2026-12-16T14:30:00Z", "2026-12-16T16:00:00Z", "America/New_York")).toBe("9:30 – 11 AM");
  });
});

describe("the second zone's gutter", () => {
  it("reads each hour line on the second zone's clock, on that day", () => {
    expect(secondZoneHour("2026-12-16", 9 * 60, "America/New_York", "America/Los_Angeles")).toBe("6 AM");
    expect(secondZoneHour("2026-12-16", 9 * 60, "America/New_York", "Asia/Kolkata", "24")).toBe("19:30");
    // New York moves its clocks two weeks before London in March: for those weeks the gap is four hours, not five.
    expect(secondZoneHour("2027-03-29", 9 * 60, "America/New_York", "Europe/London")).toBe("2 PM");
    expect(secondZoneHour("2027-03-16", 9 * 60, "America/New_York", "Europe/London")).toBe("1 PM");
    expect(secondZoneHour("2027-03-10", 9 * 60, "America/New_York", "Europe/London")).toBe("2 PM");
  });
});

describe("the settings dialog's fields", () => {
  it("take a week start, a clock, and zones the browser knows or none", () => {
    expect(parseCalendarPrefs({ weekStart: 1, clock: "24", timeZone: "America/Los_Angeles", secondTimeZone: null })).toEqual({
      ok: true,
      value: { weekStart: 1, clock: "24", timeZone: "America/Los_Angeles", secondTimeZone: null },
    });
    expect(parseCalendarPrefs({ weekStart: 0, clock: "12" })).toMatchObject({ ok: true, value: { timeZone: null, secondTimeZone: null } });
  });

  it("refuse anything else, naming the field", () => {
    expect(parseCalendarPrefs({ weekStart: 6, clock: "12" })).toMatchObject({ ok: false, field: "weekStart" });
    expect(parseCalendarPrefs({ weekStart: 0, clock: "13" })).toMatchObject({ ok: false, field: "clock" });
    expect(parseCalendarPrefs({ weekStart: 0, clock: "12", timeZone: "Mars/Olympus" })).toMatchObject({ ok: false, field: "timeZone" });
    expect(parseCalendarPrefs({ weekStart: 0, clock: "12", secondTimeZone: "'; drop table x" })).toMatchObject({ ok: false, field: "secondTimeZone" });
    expect(parseCalendarPrefs(null)).toMatchObject({ ok: false, field: "weekStart" });
  });
});
