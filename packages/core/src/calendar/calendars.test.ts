import { describe, expect, it } from "vitest";
import { CALENDAR_COLORS, CALENDAR_WEEK_START, calendarGroup, defaultCalendarColor, defaultShown, isCalendarColor, isCalendarId } from "./calendars";

const ID = "5eed0000-0000-4000-8000-00000000da7a";

describe("calendar ids", () => {
  it("are you, Deadlines, Tasks, a colleague or a matter, as the database checks them", () => {
    for (const id of ["me", "deadlines", "tasks", `member:${ID}`, `matter:${ID}`]) expect(isCalendarId(id)).toBe(true);
    for (const id of ["", "someone", "member:", `member:${ID.toUpperCase()}`, `client:${ID}`, `matter:${ID}x`, 3, null]) expect(isCalendarId(id)).toBe(false);
  });

  it("fall into their groups, and start shown except a colleague's", () => {
    expect(["me", "deadlines", "tasks", `member:${ID}`, `matter:${ID}`].map((id) => [calendarGroup(id as never), defaultShown(id as never)])).toEqual([
      ["mine", true],
      ["mine", true],
      ["mine", true],
      ["firm", false],
      ["matters", true],
    ]);
  });
});

describe("calendar colours", () => {
  it("are the palette's eight", () => {
    expect(CALENDAR_COLORS).toEqual(["blue", "teal", "green", "amber", "red", "pink", "violet", "slate"]);
    expect(isCalendarColor("violet")).toBe(true);
    expect(isCalendarColor("chartreuse")).toBe(false);
  });

  it("default to blue for you, red for deadlines and slate for tasks; colleagues and matters take turns", () => {
    expect(defaultCalendarColor("me", 0)).toBe("blue");
    expect(defaultCalendarColor("deadlines", 0)).toBe("red");
    expect(defaultCalendarColor("tasks", 0)).toBe("slate");
    const colleagues = [0, 1, 2, 3, 4].map((i) => defaultCalendarColor(`member:${ID}`, i));
    expect(new Set(colleagues).size).toBe(5);
    expect(colleagues).not.toContain("blue");
    expect(defaultCalendarColor(`member:${ID}`, 5)).toBe(colleagues[0]);
    expect(defaultCalendarColor(`matter:${ID}`, 0)).toBe("violet");
  });
});

describe("the week", () => {
  it("starts on Sunday, as a US firm's calendar does", () => {
    expect(CALENDAR_WEEK_START).toBe(0);
  });
});
