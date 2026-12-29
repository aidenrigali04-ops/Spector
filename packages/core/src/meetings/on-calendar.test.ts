import { describe, expect, it } from "vitest";
import { onCalendar, type MeetingEvent, type MeetingTime } from "./index";

/** When a meeting is, by its calendar event as it stands now (redesign R4). */

const NOW = new Date("2026-12-25T15:00:00Z");
const m = (over: Partial<MeetingTime> = {}): MeetingTime => ({ startsAt: "2027-01-04T15:00:00.000Z", endsAt: "2027-01-04T15:30:00.000Z", state: "scheduled", ...over });
const event = (over: Partial<MeetingEvent> = {}): MeetingEvent => ({
  deleted_at: null,
  all_day: false,
  starts_at: "2027-01-04T15:00:00+00:00",
  ends_at: "2027-01-04T15:30:00+00:00",
  start_date: null,
  end_date: null,
  time_zone: "America/New_York",
  recurrence: null,
  occurrence: null,
  ...over,
});
/** Mondays at 10 in New York, and the meeting of the second. */
const weekly = (over: Partial<MeetingEvent> = {}) => event({ recurrence: "FREQ=WEEKLY;BYDAY=MO", occurrence: "2027-01-11T15:00:00.000Z", ...over });
const second = m({ startsAt: "2027-01-11T15:00:00.000Z", endsAt: "2027-01-11T15:30:00.000Z" });

describe("a meeting by its calendar event", () => {
  it("is as it says when it has none, or it's over", () => {
    expect(onCalendar(m(), null, NOW)).toEqual(m());
    const done = m({ state: "completed" });
    expect(onCalendar(done, event({ starts_at: "2027-02-01T15:00:00Z", ends_at: "2027-02-01T15:30:00Z" }), NOW)).toEqual(done);
  });

  it("moves with it, and is off once it's in the trash", () => {
    const moved = event({ starts_at: "2027-01-05T16:00:00+00:00", ends_at: "2027-01-05T17:00:00+00:00" });
    expect(onCalendar(m(), moved, NOW)).toEqual({ startsAt: "2027-01-05T16:00:00.000Z", endsAt: "2027-01-05T17:00:00.000Z", state: "scheduled" });
    expect(onCalendar(m(), event({ deleted_at: "2026-12-24T15:00:00Z" }), NOW)?.state).toBe("canceled");
    // Tidied away after it happened.
    const was = { starts_at: "2026-12-18T15:00:00Z", ends_at: "2026-12-18T15:30:00Z" };
    expect(onCalendar(m(), event({ ...was, deleted_at: "2026-12-20T15:00:00Z" }), NOW)?.state).toBe("scheduled");
  });

  it("is one time of a series, at the series' own length", () => {
    expect(onCalendar(second, weekly(), NOW)).toEqual(second);
    expect(onCalendar(second, weekly({ ends_at: "2027-01-04T16:00:00+00:00" }), NOW)?.endsAt).toBe("2027-01-11T16:00:00.000Z");
  });

  it("isn't shown at a time its series no longer has: another hour, another day, or ended before it", () => {
    expect(onCalendar(second, weekly({ starts_at: "2027-01-04T16:00:00+00:00", ends_at: "2027-01-04T16:30:00+00:00" }), NOW)).toBeNull();
    expect(onCalendar(second, weekly({ starts_at: "2027-01-05T15:00:00+00:00", ends_at: "2027-01-05T15:30:00+00:00", recurrence: "FREQ=WEEKLY;BYDAY=TU" }), NOW)).toBeNull();
    expect(onCalendar(second, weekly({ recurrence: "FREQ=WEEKLY;BYDAY=MO;UNTIL=20270110" }), NOW)).toBeNull();
    // One event now, at its first time.
    expect(onCalendar(second, weekly({ recurrence: null }), NOW)).toBeNull();
    // One that has been keeps its own time.
    const past = m({ startsAt: "2026-12-14T15:00:00.000Z", endsAt: "2026-12-14T15:30:00.000Z" });
    expect(onCalendar(past, weekly({ occurrence: "2026-12-14T15:00:00.000Z" }), NOW)).toEqual(past);
  });

  it("is a whole day on the event's clock", () => {
    const day = event({ all_day: true, starts_at: null, ends_at: null, start_date: "2027-01-06", end_date: "2027-01-07" });
    expect(onCalendar(m(), day, NOW)).toEqual({ startsAt: "2027-01-06T05:00:00.000Z", endsAt: "2027-01-07T05:00:00.000Z", state: "scheduled", days: { from: "2027-01-06", to: "2027-01-07" } });
    // Once it's over it has its own times, and they're still those days.
    const done = m({ state: "completed", startsAt: "2027-01-06T05:00:00.000Z", endsAt: "2027-01-08T05:00:00.000Z" });
    expect(onCalendar(done, day, NOW)?.days).toEqual({ from: "2027-01-06", to: "2027-01-08" });
    expect(onCalendar(m({ state: "completed" }), day, NOW)?.days).toBeUndefined();
  });
});
