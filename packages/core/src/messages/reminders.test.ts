import { describe, expect, it } from "vitest";
import { isKnownEmoji } from "./emoji";
import { reminderChoices, STATUS_LASTS, STATUS_PRESETS, statusClearsAt, whenDue } from "./reminders";

const NY = "America/New_York";
/** Tuesday, December 22nd, 4:10 PM in New York. */
const now = new Date("2026-12-22T21:10:00Z");

describe("reminders", () => {
  it("offers a while from now, and mornings on the firm's clocks", () => {
    expect(reminderChoices(now, NY)).toEqual([
      { label: "In 20 minutes", at: "2026-12-22T21:30:00.000Z" },
      { label: "In 1 hour", at: "2026-12-22T22:10:00.000Z" },
      { label: "In 3 hours", at: "2026-12-23T00:10:00.000Z" },
      { label: "Tomorrow at 9:00 AM", at: "2026-12-23T14:00:00.000Z" },
      { label: "Next Monday at 9:00 AM", at: "2026-12-28T14:00:00.000Z" },
    ]);
  });
  it("says when one is due", () => {
    expect(whenDue("2026-12-22T22:10:00Z", now, NY)).toBe("today at 5:10 PM");
    expect(whenDue("2026-12-23T14:00:00Z", now, NY)).toBe("tomorrow at 9:00 AM");
    expect(whenDue("2026-12-21T14:00:00Z", now, NY)).toBe("yesterday at 9:00 AM");
    expect(whenDue("2027-01-04T14:00:00Z", now, NY)).toBe("Monday, January 4th, 2027 at 9:00 AM");
  });
});

describe("how long a status lasts", () => {
  it("offers statuses whose emoji the picker knows, each for a time that's offered", () => {
    for (const p of STATUS_PRESETS) {
      expect(isKnownEmoji(p.emoji), p.text).toBe(true);
      expect(STATUS_LASTS.map((l) => l.value)).toContain(p.lasts);
    }
  });
  it("counts from now, or to the end of the firm's day or week", () => {
    expect(statusClearsAt("always", now, NY)).toBeNull();
    expect(statusClearsAt("half_hour", now, NY)).toBe("2026-12-22T21:40:00.000Z");
    expect(statusClearsAt("four_hours", now, NY)).toBe("2026-12-23T01:10:00.000Z");
    expect(statusClearsAt("today", now, NY)).toBe("2026-12-23T05:00:00.000Z");
    expect(statusClearsAt("week", now, NY)).toBe("2026-12-28T05:00:00.000Z");
  });
  it("on a Sunday, this week ends tonight; on a Monday, in seven days", () => {
    expect(statusClearsAt("week", new Date("2026-12-27T15:00:00Z"), NY)).toBe("2026-12-28T05:00:00.000Z");
    expect(statusClearsAt("week", new Date("2026-12-28T15:00:00Z"), NY)).toBe("2027-01-04T05:00:00.000Z");
  });
  it("holds across a clock change", () => expect(statusClearsAt("today", new Date("2026-03-08T17:00:00Z"), NY)).toBe("2026-03-09T04:00:00.000Z"));
});
