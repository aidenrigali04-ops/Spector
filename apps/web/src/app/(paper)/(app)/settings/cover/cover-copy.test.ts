import { describe, expect, it } from "vitest";
import { endOfDayIn, moveLabel } from "./cover-copy";

describe("endOfDayIn", () => {
  it("is midnight after the day, in the firm's time zone", () => {
    // New York in December is UTC-5.
    expect(endOfDayIn("2026-12-24", "America/New_York")).toBe("2026-12-25T05:00:00.000Z");
    expect(endOfDayIn("2026-12-24", "UTC")).toBe("2026-12-25T00:00:00.000Z");
    // The night clocks spring forward (8 March 2026), and the night they fall back (1 November 2026).
    expect(endOfDayIn("2026-03-07", "America/New_York")).toBe("2026-03-08T05:00:00.000Z");
    expect(endOfDayIn("2026-03-08", "America/New_York")).toBe("2026-03-09T04:00:00.000Z");
    expect(endOfDayIn("2026-10-31", "America/New_York")).toBe("2026-11-01T04:00:00.000Z");
  });

  it("refuses what isn't a calendar date", () => {
    expect(endOfDayIn("", "UTC")).toBeNull();
    expect(endOfDayIn("2026-02-30", "UTC")).toBeNull();
    expect(endOfDayIn("Thursday", "UTC")).toBeNull();
  });
});

describe("moveLabel", () => {
  it("says where each moved task stands", () => {
    expect(moveLabel({ status: "pending", outcome: null, reviewed: false })).toBe("Waiting for a supervisor");
    expect(moveLabel({ status: "approved", outcome: null, reviewed: false })).toBe("Moved to the cover");
    expect(moveLabel({ status: "approved", outcome: "returned", reviewed: false })).toBe("Returned");
    expect(moveLabel({ status: "approved", outcome: "kept_completed", reviewed: false })).toBe("Completed during cover");
    expect(moveLabel({ status: "approved", outcome: "flagged", reviewed: false })).toBe("Changed during cover · needs review");
    expect(moveLabel({ status: "approved", outcome: "flagged", reviewed: true })).toBe("Changed during cover · reviewed");
    expect(moveLabel({ status: "lapsed", outcome: null, reviewed: false })).toBe("Not decided before the cover ended");
  });
});
