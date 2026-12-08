import { describe, expect, it } from "vitest";
import { clockTime } from "./time";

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
