import { describe, expect, it } from "vitest";
import { changedAgo } from "./changed";

const NY = "America/New_York";
/** 10:00 AM on Monday, December 7, 2026, in New York. */
const now = new Date("2026-12-07T15:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe("changedAgo", () => {
  it("says a moment ago for the last minute, and for a clock a little ahead", () => {
    expect(changedAgo(ago(20_000), now, NY)).toBe("a moment ago");
    expect(changedAgo(new Date(now.getTime() + 20_000), now, NY)).toBe("a moment ago");
  });

  it("counts minutes, then hours while it's still the same day in the firm's time zone", () => {
    expect(changedAgo(ago(MINUTE), now, NY)).toBe("1 minute ago");
    expect(changedAgo(ago(3 * MINUTE), now, NY)).toBe("3 minutes ago");
    expect(changedAgo(ago(HOUR), now, NY)).toBe("1 hour ago");
    expect(changedAgo(ago(2 * HOUR + 40 * MINUTE), now, NY)).toBe("2 hours ago");
  });

  it("says yesterday for the day before there: 11 PM last night is yesterday at 10 AM", () => {
    expect(changedAgo(ago(11 * HOUR), now, NY)).toBe("yesterday");
    expect(changedAgo(ago(30 * HOUR), now, NY)).toBe("yesterday");
  });

  it("names the day for anything older, with the year when it was another year", () => {
    // 04:30 UTC on December 5 is 11:30 PM on December 4 in New York.
    expect(changedAgo(new Date("2026-12-05T04:30:00Z"), now, NY)).toBe("on Dec 4");
    expect(changedAgo(new Date("2025-12-04T17:00:00Z"), now, NY)).toBe("on Dec 4, 2025");
    expect(changedAgo(new Date("2026-12-30T17:00:00Z"), new Date("2027-01-04T15:00:00Z"), NY)).toBe("on Dec 30, 2026");
  });
});
