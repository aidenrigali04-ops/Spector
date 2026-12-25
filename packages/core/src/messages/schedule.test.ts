import { describe, expect, it } from "vitest";
import { scheduleChoices } from "./schedule";

const NY = "America/New_York";

describe("scheduleChoices", () => {
  it("counts days on the firm's clocks, not UTC's", () => {
    // 11:30 PM Tuesday in New York is already Wednesday in UTC.
    expect(scheduleChoices(new Date("2026-12-09T04:30:00Z"), NY)).toEqual([
      { label: "Tomorrow at 9:00 AM", at: "2026-12-09T14:00:00.000Z" },
      { label: "Next Monday at 9:00 AM", at: "2026-12-14T14:00:00.000Z" },
    ]);
  });
  it("on a Sunday, tomorrow is Monday: one choice", () => {
    expect(scheduleChoices(new Date("2026-12-13T17:00:00Z"), NY).map((c) => c.label)).toEqual(["Tomorrow at 9:00 AM"]);
  });
  it("keeps 9:00 AM across a clock change", () => {
    // Saturday before summer time starts (March 14, 2027).
    expect(scheduleChoices(new Date("2027-03-13T17:00:00Z"), NY)[0]!.at).toBe("2027-03-14T13:00:00.000Z");
  });
});
