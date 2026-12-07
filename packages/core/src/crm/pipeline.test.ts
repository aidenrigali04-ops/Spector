import { describe, expect, it } from "vitest";
import { CONFLICTS_STATUSES, daysInStage, ENGAGEMENT_STATUSES, FEE_TERMS, isStalled, REQUIRABLE_PROPERTIES } from "./pipeline";

const NY = "America/New_York";

describe("daysInStage", () => {
  it("days in stage count New York days", () => {
    // Entered at 11:30 PM on Friday, December 4, in New York (4:30 AM on the 5th in UTC); read at 9:00 AM on Sunday the 6th.
    expect(daysInStage("2026-12-05T04:30:00Z", new Date("2026-12-06T14:00:00Z"), NY)).toBe(2);
    // Entered at 8:00 AM today, read at 9:00 AM.
    expect(daysInStage("2026-12-06T13:00:00Z", new Date("2026-12-06T14:00:00Z"), NY)).toBe(0);
    // Entered at 11:59 PM yesterday, read a minute after midnight: a day on the firm's calendar.
    expect(daysInStage("2026-12-06T04:59:00Z", new Date("2026-12-06T05:01:00Z"), NY)).toBe(1);
  });
});

describe("isStalled", () => {
  it("a stage with no limit never stalls; the limit's day is not yet stalled, the day after is", () => {
    const entered = "2026-12-03T15:00:00Z"; // 10:00 AM on December 3 in New York
    expect(isStalled(entered, null, new Date("2027-06-01T15:00:00Z"), NY)).toBe(false);
    expect(isStalled(entered, 3, new Date("2026-12-06T22:00:00Z"), NY)).toBe(false); // December 6: 3 days
    expect(isStalled(entered, 3, new Date("2026-12-07T14:00:00Z"), NY)).toBe(true); // December 7: 4 days
    expect(isStalled(entered, 1, new Date("2026-12-04T04:00:00Z"), NY)).toBe(false); // 11:00 PM the same day
  });
});

describe("matter property lists", () => {
  it("each list has its database values, in order, with labels", () => {
    expect(FEE_TERMS).toEqual([
      { value: "hourly", label: "Hourly" },
      { value: "flat_fee", label: "Flat fee" },
      { value: "contingency", label: "Contingency" },
      { value: "retainer", label: "Retainer" },
      { value: "pro_bono", label: "Pro bono" },
    ]);
    expect(CONFLICTS_STATUSES.map((s) => s.label)).toEqual(["Not started", "In review", "Cleared", "Conflict"]);
    expect(ENGAGEMENT_STATUSES.map((s) => s.label)).toEqual(["Not sent", "Sent", "Signed", "Declined"]);
    expect(REQUIRABLE_PROPERTIES).toEqual([
      { value: "practice_area", label: "Practice area" },
      { value: "jurisdiction", label: "Jurisdiction" },
      { value: "fee_terms", label: "Fee terms" },
      { value: "lead_id", label: "Lead attorney" },
      { value: "originating_id", label: "Originating attorney" },
    ]);
  });
});
