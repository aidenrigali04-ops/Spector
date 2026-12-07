import { describe, expect, it } from "vitest";
import { dueChoices, dueGroup, dueShort, dueWhen, reminderAt, reminderFor, type DueKey } from "./due";
import { zonedTime } from "./time";

const NY = "America/New_York";
const LA = "America/Los_Angeles";
/** 10:00 AM on Monday, December 7, 2026, in New York. */
const monday = new Date("2026-12-07T15:00:00Z");
const HOUR = 3_600_000;

const due = (now: Date, key: DueKey, timeZone = NY) => dueChoices(now, timeZone).find((c) => c.key === key)!.at;

describe("dueChoices", () => {
  it("due choices fall at 9:00 AM in the firm's zone", () => {
    expect(dueChoices(monday, NY).map((c) => [c.key, c.label, c.at])).toEqual([
      ["today", "Today", "2026-12-07T22:00:00.000Z"],
      ["tomorrow", "Tomorrow", "2026-12-08T14:00:00.000Z"],
      ["in_3_business_days", "In 3 business days", "2026-12-10T14:00:00.000Z"],
      ["next_week", "Next week", "2026-12-14T14:00:00.000Z"],
      ["custom", "Custom date", null],
      ["none", "No due date", null],
    ]);
    // The same moment in a Los Angeles firm: 9:00 AM there.
    expect(due(monday, "tomorrow", LA)).toBe("2026-12-08T17:00:00.000Z");
  });

  it("In 3 business days skips the weekend", () => {
    // From Thursday: Friday, Monday, Tuesday. From Friday or Saturday: Wednesday.
    expect(due(new Date("2026-12-10T15:00:00Z"), "in_3_business_days")).toBe("2026-12-15T14:00:00.000Z");
    expect(due(new Date("2026-12-11T15:00:00Z"), "in_3_business_days")).toBe("2026-12-16T14:00:00.000Z");
    expect(due(new Date("2026-12-12T15:00:00Z"), "in_3_business_days")).toBe("2026-12-16T14:00:00.000Z");
    // 11:30 PM on Thursday in New York is Friday in UTC; the firm's Thursday counts.
    expect(due(new Date("2026-12-11T04:30:00Z"), "in_3_business_days")).toBe("2026-12-15T14:00:00.000Z");
  });

  it("Today is 5:00 PM, and once that's passed, the end of the day", () => {
    // 6:00 PM on Monday in New York.
    expect(due(new Date("2026-12-07T23:00:00Z"), "today")).toBe("2026-12-08T04:59:00.000Z");
  });

  it("Next week is the coming Monday, even from a Sunday", () => {
    expect(due(new Date("2026-12-13T15:00:00Z"), "next_week")).toBe("2026-12-14T14:00:00.000Z");
  });
});

describe("custom dates", () => {
  it("a custom date and time are the firm's, whatever the browser's zone", () => {
    const was = process.env.TZ;
    process.env.TZ = LA;
    try {
      const at = zonedTime("2026-12-10", "15:30", NY);
      // This process now reads clocks in Los Angeles ...
      expect(new Date(at).getHours()).toBe(12);
      // ... and the firm's 3:30 PM is still New York's.
      expect(at).toBe("2026-12-10T20:30:00.000Z");
      expect(dueWhen(at, NY)).toBe("Thu, Dec 10, 3:30 PM");
    } finally {
      if (was === undefined) delete process.env.TZ;
      else process.env.TZ = was;
    }
  });
});

describe("reminders", () => {
  it("reminders count back from the due time", () => {
    const at = "2026-12-10T14:00:00.000Z";
    expect(reminderAt(at, "none", NY)).toBeNull();
    expect(reminderAt(at, "at_due", NY)).toBe(at);
    expect(reminderAt(at, "hour_before", NY)).toBe("2026-12-10T13:00:00.000Z");
    expect(reminderAt(at, "day_before", NY)).toBe("2026-12-09T14:00:00.000Z");
    // A day before is the same time on the firm's clocks the day before: 9:00 AM on Sunday,
    // March 8, 2026 (daylight time) is reminded at 9:00 AM on Saturday, 23 hours earlier.
    expect(reminderAt("2026-03-08T13:00:00.000Z", "day_before", NY)).toBe("2026-03-07T14:00:00.000Z");
  });

  it("reminderFor reads the choice back from the two times", () => {
    const at = "2026-12-10T14:00:00+00:00";
    expect(reminderFor(at, null, NY)).toBe("none");
    expect(reminderFor(null, null, NY)).toBe("none");
    expect(reminderFor(at, "2026-12-10T14:00:00+00:00", NY)).toBe("at_due");
    expect(reminderFor(at, "2026-12-10T13:00:00+00:00", NY)).toBe("hour_before");
    expect(reminderFor(at, "2026-12-09T14:00:00+00:00", NY)).toBe("day_before");
  });
});

describe("dueGroup", () => {
  it("dueGroup puts a task due last night in Overdue and one due at 11:30 pm tonight in Today", () => {
    // 9:00 PM on Sunday.
    expect(dueGroup("2026-12-07T02:00:00.000Z", monday, NY)).toBe("overdue");
    // 11:30 PM on Monday in New York, which is Tuesday in UTC.
    expect(dueGroup("2026-12-08T04:30:00.000Z", monday, NY)).toBe("today");
    expect(dueGroup("2026-12-08T14:00:00.000Z", monday, NY)).toBe("tomorrow");
    expect(dueGroup("2026-12-10T14:00:00.000Z", monday, NY)).toBe("this_week");
    // 11:00 PM on Sunday ends the week; Monday starts the next.
    expect(dueGroup("2026-12-14T04:00:00.000Z", monday, NY)).toBe("this_week");
    expect(dueGroup("2026-12-14T14:00:00.000Z", monday, NY)).toBe("later");
    expect(dueGroup(null, monday, NY)).toBe("none");
  });

  it("a task due earlier today is overdue once its time has passed", () => {
    expect(dueGroup(new Date(monday.getTime() - HOUR).toISOString(), monday, NY)).toBe("overdue");
  });
});

describe("dueShort", () => {
  it("says when, as short as its group allows", () => {
    expect(dueShort("2026-12-07T22:00:00.000Z", monday, NY)).toBe("5:00 PM");
    // Tomorrow's group already says the day, as Today's does.
    expect(dueShort("2026-12-08T14:00:00.000Z", monday, NY)).toBe("9:00 AM");
    expect(dueShort("2026-12-10T14:00:00.000Z", monday, NY)).toBe("Thu, 9:00 AM");
    expect(dueShort("2026-12-21T14:00:00.000Z", monday, NY)).toBe("Dec 21");
    expect(dueShort("2026-12-06T14:00:00.000Z", monday, NY)).toBe("Yesterday");
    expect(dueShort("2026-12-01T14:00:00.000Z", monday, NY)).toBe("Dec 1");
    expect(dueShort("2028-01-04T14:00:00.000Z", monday, NY)).toBe("Jan 4, 2028");
  });
});
