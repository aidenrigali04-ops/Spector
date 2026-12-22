import { describe, expect, it } from "vitest";
import { clockTime, dayLabel, keptTime, versionTime } from "./time";

describe("clockTime", () => {
  it("tells the time of day in the firm's zone, whatever the computer's", () => {
    const at = new Date("2026-12-07T16:42:00Z");
    expect(clockTime(at, "America/New_York")).toBe("11:42 AM");
    expect(clockTime(at, "America/Los_Angeles")).toBe("8:42 AM");
    expect(clockTime(at, "Asia/Tokyo")).toBe("1:42 AM");
  });

  it("says noon and midnight as 12, with the minutes padded", () => {
    expect(clockTime(new Date("2026-12-07T17:05:00Z"), "America/New_York")).toBe("12:05 PM");
    expect(clockTime(new Date("2026-12-07T05:00:00Z"), "America/New_York")).toBe("12:00 AM");
  });

  it("follows the daylight-time change", () => {
    // 2:30 PM in New York both days: EDT on Oct 31, EST on Nov 2.
    expect(clockTime(new Date("2026-10-31T18:30:00Z"), "America/New_York")).toBe("2:30 PM");
    expect(clockTime(new Date("2026-11-02T19:30:00Z"), "America/New_York")).toBe("2:30 PM");
  });
});

describe("keptTime", () => {
  const now = new Date("2026-12-07T20:00:00Z");
  it("is the time of day when it's today in the firm's zone", () => {
    expect(keptTime(new Date("2026-12-07T16:42:00Z"), "America/New_York", now)).toBe("11:42 AM");
  });
  it("has the date on another day, and the year in another year", () => {
    expect(keptTime(new Date("2026-12-03T16:42:00Z"), "America/New_York", now)).toBe(
      "Dec 3, 11:42 AM",
    );
    expect(keptTime(new Date("2025-12-03T16:42:00Z"), "America/New_York", now)).toBe(
      "Dec 3, 2025, 11:42 AM",
    );
  });
  it("goes by the firm's day, not the computer's", () => {
    // 3:00 AM on Dec 8 in UTC is still Dec 7 in New York.
    expect(
      keptTime(
        new Date("2026-12-08T03:00:00Z"),
        "America/New_York",
        new Date("2026-12-08T04:00:00Z"),
      ),
    ).toBe("10:00 PM");
  });
});

describe("dayLabel and versionTime", () => {
  const now = new Date("2026-12-22T18:00:00Z");
  const ny = "America/New_York";
  it("head a version list's days as Google Docs does, in the firm's time zone", () => {
    expect(dayLabel(new Date("2026-12-22T14:00:00Z"), ny, now)).toBe("Today");
    // 2 AM UTC on the 22nd is still the 21st in New York.
    expect(dayLabel(new Date("2026-12-22T02:00:00Z"), ny, now)).toBe("Yesterday");
    expect(dayLabel(new Date("2026-12-20T15:00:00Z"), ny, now)).toBe("December 20");
    expect(dayLabel(new Date("2025-12-20T15:00:00Z"), ny, now)).toBe("December 20, 2025");
  });
  it("name a version by its date and time", () => {
    expect(versionTime(new Date("2026-12-22T19:04:00Z"), ny, now)).toBe("December 22, 2:04 PM");
    expect(versionTime(new Date("2025-03-01T15:30:00Z"), ny, now)).toBe("March 1, 2025, 10:30 AM");
  });
});
