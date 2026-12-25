import { describe, expect, it } from "vitest";
import { dividerLabel, listTime, messageDay, messageFullTime, messageTime, sinceWhen } from "./time";

const NY = "America/New_York";

describe("message times", () => {
  it("writes the time and the full time in the firm's zone", () => {
    expect(messageTime("2026-12-07T21:10:23Z", NY)).toBe("4:10 PM");
    expect(messageFullTime("2026-12-07T21:10:23Z", new Date("2026-12-20T12:00:00Z"), NY)).toBe("Monday, December 7th at 4:10:23 PM");
  });

  it("adds the year only when it isn't this year, with the right ordinals", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    expect(messageDay("2026-12-01T17:00:00Z", now, NY)).toBe("Tuesday, December 1st");
    expect(messageDay("2026-12-12T17:00:00Z", now, NY)).toBe("Saturday, December 12th");
    expect(messageDay("2025-12-22T17:00:00Z", now, NY)).toBe("Monday, December 22nd, 2025");
  });

  it("turns Yesterday over at the firm's midnight", () => {
    const now = new Date("2026-12-08T05:30:00Z"); // 12:30 am on the 8th in New York
    expect(dividerLabel("2026-12-08T05:10:00Z", now, NY)).toBe("Today");
    expect(dividerLabel("2026-12-08T04:50:00Z", now, NY)).toBe("Yesterday");
  });

  it("is short in a list", () => {
    const now = new Date("2026-12-20T17:00:00Z");
    expect(["2026-12-20T14:10:00Z", "2026-12-19T23:00:00Z", "2026-12-04T17:00:00Z", "2025-12-04T17:00:00Z"].map((at) => listTime(at, now, NY))).toEqual(["9:10 AM", "Yesterday", "Dec 4", "Dec 4, 2025"]);
  });

  it("says since when something is new, with its day unless that's today", () => {
    const now = new Date("2026-12-20T17:00:00Z");
    expect(["2026-12-20T14:10:00Z", "2026-12-19T23:00:00Z", "2026-12-07T21:10:00Z"].map((at) => sinceWhen(at, now, NY))).toEqual(["9:10 AM", "yesterday at 6:00 PM", "Monday, December 7th at 4:10 PM"]);
  });
});
