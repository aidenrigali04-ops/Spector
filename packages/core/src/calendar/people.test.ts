import { describe, expect, it } from "vitest";
import { defaultHours, guestSummary, guestWarnings, hoursLabel, offHours, outsideHours, slotLabel, spanOnDay, parseWorkingHours, responseLabel, suggestSlots, type WorkingHours } from "./people";

const NY = defaultHours("America/New_York");
const LONDON: WorkingHours = { timeZone: "Europe/London", days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" };
const TOKYO: WorkingHours = { timeZone: "Asia/Tokyo", days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" };
/** Tue Dec 15, 2026, at a time on New York's clock (UTC−5 in December). */
const ny = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return new Date(Date.UTC(2026, 11, 15, h + 5, m)).toISOString();
};

describe("hoursLabel", () => {
  it("says the hours and the days, short", () => {
    expect(hoursLabel(NY)).toBe("9 AM – 5 PM, Mon–Fri");
    expect(hoursLabel({ ...NY, days: [1, 3, 5], start: "08:30", end: "16:30" })).toBe("8:30 AM – 4:30 PM, Mon, Wed, Fri");
    expect(hoursLabel({ ...NY, days: [1, 2], start: "13:00", end: "17:00" })).toBe("1 – 5 PM, Mon, Tue");
    expect(hoursLabel({ ...NY, days: [6, 1, 2, 3, 4, 5] })).toBe("9 AM – 5 PM, Mon–Sat");
    expect(hoursLabel({ ...NY, days: [0, 1, 2, 3, 4, 5, 6] })).toBe("9 AM – 5 PM, every day");
    expect(hoursLabel({ ...NY, days: [] })).toBe("Off");
  });
});

describe("outsideHours", () => {
  it("reads the event on the person's own clock, whatever zone it was set in", () => {
    expect(outsideHours(NY, ny("09:00"), ny("10:00"))).toBe(false);
    expect(outsideHours(NY, ny("08:30"), ny("09:30"))).toBe(true);
    expect(outsideHours(NY, ny("16:00"), ny("17:00"))).toBe(false);
    expect(outsideHours(NY, ny("16:30"), ny("17:30"))).toBe(true);
    // 4 PM in London is 11 AM in New York.
    expect(outsideHours(NY, "2026-12-15T16:00:00.000Z", "2026-12-15T17:00:00.000Z")).toBe(false);
    expect(outsideHours(LONDON, ny("13:00"), ny("14:00"))).toBe(true);
  });

  it("is outside on a day off, across midnight, and never when hours are off", () => {
    expect(outsideHours(NY, "2026-12-19T15:00:00.000Z", "2026-12-19T16:00:00.000Z")).toBe(true);
    expect(outsideHours(NY, "2026-12-16T04:00:00.000Z", "2026-12-16T06:00:00.000Z")).toBe(true);
    expect(outsideHours({ ...NY, days: [] }, "2026-12-19T15:00:00.000Z", "2026-12-19T16:00:00.000Z")).toBe(false);
  });
});

describe("suggestSlots", () => {
  const day = "2026-12-15";
  const timeZone = "America/New_York";

  it("offers the first free hours inside everyone's hours, one after another; a slot may end as a meeting starts", () => {
    const got = suggestSlots({ day, timeZone, length: 60, people: [{ hours: NY, busy: [{ from: ny("10:00"), to: ny("11:00") }] }, { hours: NY, busy: [] }] });
    expect(got).toEqual([
      { startsAt: ny("09:00"), endsAt: ny("10:00") },
      { startsAt: ny("11:00"), endsAt: ny("12:00") },
      { startsAt: ny("12:00"), endsAt: ny("13:00") },
    ]);
  });

  it("keeps to the hours everyone shares across zones", () => {
    // London's 9 to 5 is New York's 4 AM to noon.
    const got = suggestSlots({ day, timeZone, length: 60, people: [{ hours: NY, busy: [{ from: ny("09:00"), to: ny("10:00") }] }, { hours: LONDON, busy: [] }] });
    expect(got).toEqual([
      { startsAt: ny("10:00"), endsAt: ny("11:00") },
      { startsAt: ny("11:00"), endsAt: ny("12:00") },
    ]);
  });

  it("finds nothing when no hours overlap, on a day off, or when the day is full", () => {
    expect(suggestSlots({ day, timeZone, length: 60, people: [{ hours: NY, busy: [] }, { hours: TOKYO, busy: [] }] })).toEqual([]);
    expect(suggestSlots({ day: "2026-12-19", timeZone, length: 30, people: [{ hours: NY, busy: [] }] })).toEqual([]);
    expect(suggestSlots({ day, timeZone, length: 30, people: [{ hours: NY, busy: [{ from: ny("08:00"), to: ny("18:00") }] }] })).toEqual([]);
  });

  it("starts no earlier than asked, on a 15-minute line", () => {
    const got = suggestSlots({ day, timeZone, length: 45, people: [{ hours: NY, busy: [] }], after: ny("11:20") });
    expect(got[0]).toEqual({ startsAt: ny("11:30"), endsAt: ny("12:15") });
  });

  it("uses 9 to 5 on the day's clock when nobody keeps hours", () => {
    const got = suggestSlots({ day, timeZone, length: 60, people: [{ hours: { ...NY, days: [] }, busy: [] }] });
    expect(got[0]).toEqual({ startsAt: ny("09:00"), endsAt: ny("10:00") });
  });
});

describe("answers", () => {
  it("names each answer and counts them", () => {
    expect([responseLabel("yes"), responseLabel("no"), responseLabel("maybe"), responseLabel("needs_action")]).toEqual(["Going", "Not going", "Maybe", "Awaiting"]);
    expect(guestSummary([{ response: "yes" }, { response: "maybe" }, { response: "yes" }, { response: "needs_action" }])).toBe("2 yes, 1 maybe, 1 awaiting");
    expect(guestSummary([{ response: "no" }, { response: "yes" }])).toBe("1 yes, 1 no");
    expect(guestSummary([])).toBe("");
  });
});

describe("parseWorkingHours", () => {
  it("keeps the days in week order, once each, and names the field that's wrong", () => {
    expect(parseWorkingHours({ timeZone: "America/Chicago", days: [5, 1, 3, 1], start: "08:00", end: "16:30" })).toEqual({
      ok: true,
      value: { timeZone: "America/Chicago", days: [1, 3, 5], start: "08:00", end: "16:30" },
    });
    expect(parseWorkingHours({ timeZone: "America/Chicago", days: [], start: "09:00", end: "17:00" })).toMatchObject({ ok: true, value: { days: [] } });
    expect(parseWorkingHours({ timeZone: "Mars/Olympus", days: [1], start: "09:00", end: "17:00" })).toEqual({ ok: false, field: "timeZone", message: "Choose a time zone" });
    expect(parseWorkingHours({ timeZone: "UTC", days: [7], start: "09:00", end: "17:00" })).toEqual({ ok: false, field: "days", message: "Choose the days" });
    expect(parseWorkingHours({ timeZone: "UTC", days: [1], start: "9am", end: "17:00" })).toEqual({ ok: false, field: "start", message: "Choose a start time" });
    expect(parseWorkingHours({ timeZone: "UTC", days: [1], start: "17:00", end: "09:00" })).toEqual({ ok: false, field: "end", message: "Ends before it starts" });
    expect(parseWorkingHours(null)).toMatchObject({ ok: false });
  });
});

describe("guestWarnings", () => {
  const CHICAGO: WorkingHours = { timeZone: "America/Chicago", days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" };
  const timed = (from: string, to: string) => ({ allDay: false, startsAt: ny(from), endsAt: ny(to), startDate: null, endDate: null, timeZone: "America/New_York" });
  const sam = (busy: { from: string; to: string; away: boolean }[] = []) => ({ name: "Sam Reyes", hours: NY, busy });

  it("says who is outside working hours, on their own clock, and nothing for whoever is inside them", () => {
    expect(guestWarnings({ event: timed("19:00", "20:00"), people: [sam()] })).toEqual(["Sam Reyes is outside working hours (9 AM – 5 PM, Mon–Fri)"]);
    expect(guestWarnings({ event: timed("10:00", "11:00"), people: [sam()] })).toEqual([]);
    // 9 AM in New York is 8 AM in Chicago.
    expect(guestWarnings({ event: timed("09:00", "10:00"), people: [{ name: "Pat Lee", hours: CHICAGO, busy: [] }] })).toEqual([
      "Pat Lee is outside working hours (9 AM – 5 PM, Mon–Fri, Chicago time)",
    ]);
  });

  it("says who is out of office instead, and leaves alone a busy time that isn't", () => {
    const away = { from: ny("00:00"), to: new Date(Date.parse(ny("00:00")) + 86_400_000).toISOString(), away: true };
    expect(guestWarnings({ event: timed("19:00", "20:00"), people: [sam([away])] })).toEqual(["Sam Reyes is out of office"]);
    expect(guestWarnings({ event: timed("10:00", "11:00"), people: [sam([{ from: ny("10:00"), to: ny("11:00"), away: false }])] })).toEqual([]);
  });

  it("checks an all-day event for out of office only", () => {
    const allDay = { allDay: true, startsAt: null, endsAt: null, startDate: "2026-12-15", endDate: "2026-12-16", timeZone: "America/New_York" };
    expect(guestWarnings({ event: allDay, people: [sam()] })).toEqual([]);
    expect(guestWarnings({ event: allDay, people: [sam([{ from: ny("12:00"), to: ny("13:00"), away: true }])] })).toEqual(["Sam Reyes is out of office"]);
  });

  it("says nothing of an event whose times don't read yet", () => {
    expect(guestWarnings({ event: { ...timed("10:00", "11:00"), startsAt: null }, people: [sam()] })).toEqual([]);
  });
});

describe("offHours", () => {
  const Z = "America/New_York";

  it("is the day before 9 and after 5 on a working day, and all of a day off", () => {
    expect(offHours(NY, "2026-12-15", Z)).toEqual([
      { start: 0, end: 9 * 60 },
      { start: 17 * 60, end: 24 * 60 },
    ]);
    expect(offHours(NY, "2026-12-19", Z)).toEqual([{ start: 0, end: 24 * 60 }]);
  });

  it("reads someone's hours on their own clock and draws them on the grid's", () => {
    // London's 9 to 5 is 4 AM to noon in New York.
    expect(offHours(LONDON, "2026-12-15", Z)).toEqual([
      { start: 0, end: 4 * 60 },
      { start: 12 * 60, end: 24 * 60 },
    ]);
    // Tokyo's 9 to 5 is 7 PM to 3 AM the night before in New York: its Monday starts on New York's Sunday evening,
    // and its Friday ends early on New York's Friday.
    expect(offHours(TOKYO, "2026-12-13", Z)).toEqual([{ start: 0, end: 19 * 60 }]);
    expect(offHours(TOKYO, "2026-12-15", Z)).toEqual([{ start: 3 * 60, end: 19 * 60 }]);
    expect(offHours(TOKYO, "2026-12-18", Z)).toEqual([{ start: 3 * 60, end: 24 * 60 }]);
  });

  it("shades nothing for someone who keeps no hours", () => {
    expect(offHours({ ...NY, days: [] }, "2026-12-15", Z)).toEqual([]);
  });

  it("keeps to the clock across a change of clocks", () => {
    // New York springs forward on Sunday, March 8; London not until the 29th, so that week it's 4 hours ahead.
    expect(offHours({ ...NY, days: [0, 1, 2, 3, 4, 5, 6] }, "2026-03-08", Z)).toEqual([
      { start: 0, end: 9 * 60 },
      { start: 17 * 60, end: 24 * 60 },
    ]);
    expect(offHours(LONDON, "2026-03-09", Z)).toEqual([
      { start: 0, end: 5 * 60 },
      { start: 13 * 60, end: 24 * 60 },
    ]);
  });
});

describe("slotLabel", () => {
  it("names a suggested slot by its day and times on the given clock", () => {
    expect(slotLabel(ny("14:00"), ny("15:00"), "America/New_York")).toBe("Tue, Dec 15, 2 – 3 PM");
    expect(slotLabel(ny("11:30"), ny("12:15"), "America/Chicago")).toBe("Tue, Dec 15, 10:30 – 11:15 AM");
  });
});

describe("spanOnDay", () => {
  const Z = "America/New_York";

  it("places a time on a day's column, in minutes on its clock", () => {
    expect(spanOnDay(ny("14:00"), ny("15:30"), "2026-12-15", Z)).toEqual({ start: 14 * 60, end: 15 * 60 + 30 });
  });

  it("cuts what runs past either midnight, and is nothing on another day", () => {
    expect(spanOnDay(ny("22:00"), new Date(Date.parse(ny("22:00")) + 4 * 3_600_000).toISOString(), "2026-12-15", Z)).toEqual({ start: 22 * 60, end: 24 * 60 });
    expect(spanOnDay(ny("22:00"), new Date(Date.parse(ny("22:00")) + 4 * 3_600_000).toISOString(), "2026-12-16", Z)).toEqual({ start: 0, end: 2 * 60 });
    expect(spanOnDay(ny("14:00"), ny("15:00"), "2026-12-16", Z)).toBeNull();
  });
});
