import { describe, expect, it } from "vitest";
import { RECENT_GROUP_LABEL, recentGroup } from "./recents";

const NY = "America/New_York";

describe("recentGroup", () => {
  it("uses calendar days in the firm's zone", () => {
    // 12:10 AM Dec 7 in New York; 11:30 PM Dec 6 was 40 minutes earlier.
    const now = new Date("2026-12-07T05:10:00Z");
    expect(recentGroup(new Date("2026-12-07T04:30:00Z"), now, NY)).toBe("yesterday");
    expect(recentGroup(new Date("2026-12-07T05:00:00Z"), now, NY)).toBe("today");
    expect(recentGroup(new Date("2026-12-08T05:00:00Z"), now, NY)).toBe("today");
  });

  it("groups by days back", () => {
    const now = new Date("2026-12-07T15:00:00Z");
    const back = (d: number) => new Date(now.getTime() - d * 86_400_000);
    expect(recentGroup(back(1), now, NY)).toBe("yesterday");
    expect(recentGroup(back(2), now, NY)).toBe("week");
    expect(recentGroup(back(7), now, NY)).toBe("week");
    expect(recentGroup(back(8), now, NY)).toBe("month");
    expect(recentGroup(back(30), now, NY)).toBe("month");
    expect(recentGroup(back(31), now, NY)).toBe("earlier");
  });

  it("counts calendar days across the daylight-time change", () => {
    // Nov 1, 2026 is a 25-hour day in New York.
    const now = new Date("2026-11-02T01:00:00Z"); // 8 PM Nov 1 (EST)
    expect(recentGroup(new Date("2026-11-01T03:00:00Z"), now, NY)).toBe("yesterday"); // 11 PM Oct 31 (EDT)
    expect(recentGroup(new Date("2026-10-26T12:00:00Z"), now, NY)).toBe("week"); // 6 days back
    expect(recentGroup(new Date("2026-10-25T12:00:00Z"), now, NY)).toBe("week"); // 7 days back
    expect(recentGroup(new Date("2026-10-24T12:00:00Z"), now, NY)).toBe("month"); // 8 days back
    expect(recentGroup(new Date("2026-10-03T12:00:00Z"), now, NY)).toBe("month"); // 29 back
    expect(recentGroup(new Date("2026-10-02T12:00:00Z"), now, NY)).toBe("month"); // 30 back
    expect(recentGroup(new Date("2026-10-01T12:00:00Z"), now, NY)).toBe("earlier"); // 31 back
  });

  it("labels each group", () => {
    expect(RECENT_GROUP_LABEL).toEqual({
      today: "Today",
      yesterday: "Yesterday",
      week: "Previous 7 days",
      month: "Previous 30 days",
      earlier: "Earlier",
    });
  });
});
