import { describe, expect, it } from "vitest";
import { pauseChoices, pausedUntil, untilText, type QuietHours } from "./quiet";

const NY = "America/New_York";
// Tuesday, December 22, 2026, 4:10 PM in New York.
const now = new Date("2026-12-22T21:10:00Z");
const office: QuietHours = { days: "weekdays", from: "08:00", to: "18:00" };
const paused = (at: string, until: string | null, hours: QuietHours | null = null, awake: string | null = null) => pausedUntil({ until, awake, hours }, new Date(at), NY);

describe("pausedUntil", () => {
  it("is a pause for a time, until it's over", () => {
    expect(paused("2026-12-22T21:10:00Z", "2026-12-22T22:00:00.000Z")).toBe("2026-12-22T22:00:00.000Z");
    expect(paused("2026-12-22T22:00:00Z", "2026-12-22T22:00:00.000Z")).toBeNull();
    expect(paused("2026-12-22T21:10:00Z", null)).toBeNull();
  });

  it("keeps the hours of a schedule, on the firm's clocks", () => {
    expect(paused("2026-12-22T21:10:00Z", null, office)).toBeNull();
    // 6:00 PM on Tuesday, until 8:00 AM on Wednesday.
    expect(paused("2026-12-22T23:00:00Z", null, office)).toBe("2026-12-23T13:00:00.000Z");
    // 7:59 AM the next day, and 8:00.
    expect(paused("2026-12-23T12:59:00Z", null, office)).toBe("2026-12-23T13:00:00.000Z");
    expect(paused("2026-12-23T13:00:00Z", null, office)).toBeNull();
  });

  it("is quiet all weekend with weekdays, and not with every day", () => {
    // Friday 6:30 PM, until Monday 8:00 AM.
    expect(paused("2026-12-25T23:30:00Z", null, office)).toBe("2026-12-28T13:00:00.000Z");
    expect(paused("2026-12-26T15:00:00Z", null, office)).toBe("2026-12-28T13:00:00.000Z");
    expect(paused("2026-12-26T15:00:00Z", null, { ...office, days: "every" })).toBeNull();
  });

  it("goes past midnight when the hours do", () => {
    const late: QuietHours = { days: "weekdays", from: "14:00", to: "02:00" };
    // Friday's hours end at 2:00 AM on Saturday.
    expect(paused("2026-12-26T06:00:00Z", null, late)).toBeNull();
    expect(paused("2026-12-26T07:00:00Z", null, late)).toBe("2026-12-28T19:00:00.000Z");
  });

  it("is never quiet when the hours are the whole day", () => {
    expect(paused("2026-12-22T05:30:00Z", null, { days: "every", from: "00:00", to: "00:00" })).toBeNull();
  });

  it("runs on into quiet hours when a pause ends in them", () => {
    // Paused until 7:00 PM, and quiet from 6:00 PM: back at 8:00 AM.
    expect(paused("2026-12-22T21:10:00Z", "2026-12-23T00:00:00.000Z", office)).toBe("2026-12-23T13:00:00.000Z");
  });

  it("leaves out quiet hours for someone who said they're here, until the time they said", () => {
    // Tuesday 9:00 PM, here until Wednesday's hours start at 8:00 AM.
    const awake = "2026-12-23T13:00:00.000Z";
    expect(paused("2026-12-23T02:00:00Z", null, office, awake)).toBeNull();
    // The next evening is quiet again.
    expect(paused("2026-12-23T23:00:00Z", null, office, awake)).toBe("2026-12-24T13:00:00.000Z");
    // A pause for a time still counts, and ends in the hours they're here for.
    expect(paused("2026-12-23T02:00:00Z", "2026-12-23T03:00:00.000Z", office, awake)).toBe("2026-12-23T03:00:00.000Z");
  });

  it("keeps its hours when the clocks change", () => {
    // Saturday, March 13, 2027, 10:00 PM: summer time starts that night.
    expect(paused("2027-03-14T03:00:00Z", null, { days: "every", from: "08:00", to: "18:00" })).toBe("2027-03-14T12:00:00.000Z");
  });
});

describe("pauseChoices", () => {
  it("is a while, tomorrow morning or Monday's", () => {
    expect(pauseChoices(now, NY)).toEqual([
      { label: "For 30 minutes", at: "2026-12-22T21:40:00.000Z" },
      { label: "For 1 hour", at: "2026-12-22T22:10:00.000Z" },
      { label: "For 2 hours", at: "2026-12-22T23:10:00.000Z" },
      { label: "Until tomorrow at 9:00 AM", at: "2026-12-23T14:00:00.000Z" },
      { label: "Until Monday at 9:00 AM", at: "2026-12-28T14:00:00.000Z" },
    ]);
  });
});

describe("untilText", () => {
  it("leaves out the day when it's today", () => {
    expect(untilText("2026-12-22T22:00:00Z", now, NY)).toBe("until 5:00 PM");
    expect(untilText("2026-12-23T14:00:00Z", now, NY)).toBe("until tomorrow at 9:00 AM");
    expect(untilText("2026-12-28T14:00:00Z", now, NY)).toBe("until Monday, December 28th at 9:00 AM");
  });
});
