import { describe, expect, it } from "vitest";
import { describeRepeat, followDay, isOccurrence, lastOccurrenceDay, occurrenceAt, occurrences, parseRule, shiftSeries, repeatPresets, ruleText, splitSeries, type Repeat, type Series } from "./recurrence";

const NY = "America/New_York";
const never = { never: true } as const;
/** A range on New York's clock, from midnight on the first day to midnight after the last. */
const days = (first: string, last: string) => ({
  from: new Date(`${first}T05:00:00Z`).toISOString(),
  to: new Date(Date.parse(`${last}T05:00:00Z`) + 86_400_000).toISOString(),
  timeZone: NY,
});
/** A weekly-on-Tuesday meeting, 9 to 10 AM in New York, from Tue Dec 15, 2026. */
const tuesdays = (rule: Partial<Repeat> = {}): Series => ({
  allDay: false,
  startsAt: "2026-12-15T14:00:00.000Z",
  endsAt: "2026-12-15T15:00:00.000Z",
  timeZone: NY,
  rule: { freq: "weekly", interval: 1, days: [2], ends: never, ...rule },
});
const allDay = (startDate: string, rule: Repeat, endDate = addOne(startDate)): Series => ({ allDay: true, startDate, endDate, timeZone: NY, rule });
function addOne(day: string) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}
const starts = (s: Series, range: { from: string; to: string; timeZone: string }, skip?: Set<string>) =>
  occurrences(s, range, skip).map((o) => o.startDate ?? o.startsAt);

describe("parseRule and ruleText", () => {
  it("read and write the rules Google's menu makes, the same way each time", () => {
    const cases: [string, Repeat][] = [
      ["FREQ=DAILY", { freq: "daily", interval: 1, ends: never }],
      ["FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=6", { freq: "weekly", interval: 2, days: [1, 3], ends: { count: 6 } }],
      ["FREQ=MONTHLY;BYDAY=-1FR;UNTIL=20270331", { freq: "monthly", interval: 1, monthly: { nth: -1, weekday: 5 }, ends: { until: "2027-03-31" } }],
      ["FREQ=MONTHLY;BYMONTHDAY=31", { freq: "monthly", interval: 1, monthly: { day: 31 }, ends: never }],
      ["FREQ=YEARLY;INTERVAL=2", { freq: "yearly", interval: 2, ends: never }],
    ];
    for (const [text, rule] of cases) {
      expect(parseRule(text)).toEqual(rule);
      expect(ruleText(rule)).toBe(text);
    }
    // Days come out in the week's order, once each; the RRULE: prefix and lower case are read too.
    expect(ruleText(parseRule("rrule:freq=weekly;byday=we,mo,we")!)).toBe("FREQ=WEEKLY;BYDAY=MO,WE");
  });

  it("refuses anything outside that subset", () => {
    for (const text of [
      "",
      "FREQ=HOURLY",
      "FREQ=WEEKLY;BYSETPOS=1",
      "FREQ=DAILY;INTERVAL=0",
      "FREQ=DAILY;INTERVAL=100",
      "FREQ=DAILY;COUNT=731",
      "FREQ=DAILY;COUNT=0",
      "FREQ=DAILY;COUNT=2;UNTIL=20270101",
      "FREQ=DAILY;UNTIL=20270231",
      "FREQ=DAILY;FREQ=WEEKLY",
      "FREQ=WEEKLY;BYDAY=3TU",
      "FREQ=MONTHLY;BYDAY=5TU",
      "FREQ=MONTHLY;BYDAY=MO,TU",
      "FREQ=MONTHLY;BYMONTHDAY=15;BYDAY=TU",
      "FREQ=MONTHLY;BYMONTHDAY=32",
      "FREQ=DAILY;BYDAY=MO",
      "FREQ=YEARLY;BYMONTHDAY=1",
      "INTERVAL=2",
    ]) {
      expect(parseRule(text), text).toBeNull();
    }
  });
});

describe("occurrences", () => {
  it("keeps a weekly 9 AM meeting at 9 AM in New York across both clock changes", () => {
    const s = tuesdays();
    expect(starts(s, days("2027-03-07", "2027-03-20"))).toEqual(["2027-03-09T14:00:00.000Z", "2027-03-16T13:00:00.000Z"]);
    expect(starts(s, days("2027-10-31", "2027-11-13"))).toEqual(["2027-11-02T13:00:00.000Z", "2027-11-09T14:00:00.000Z"]);
    // Each keeps the series' hour-long length, and its key is its own start.
    expect(occurrences(s, days("2027-03-14", "2027-03-20"))).toEqual([
      { key: "2027-03-16T13:00:00.000Z", startsAt: "2027-03-16T13:00:00.000Z", endsAt: "2027-03-16T14:00:00.000Z", startDate: null, endDate: null },
    ]);
  });

  it("never draws one before the series starts or after it ends, and counts the start", () => {
    expect(starts(tuesdays(), days("2026-12-06", "2026-12-19"))).toEqual(["2026-12-15T14:00:00.000Z"]);
    expect(starts(tuesdays({ ends: { count: 2 } }), days("2026-12-13", "2027-01-09"))).toEqual(["2026-12-15T14:00:00.000Z", "2026-12-22T14:00:00.000Z"]);
    // Until a day takes that day.
    expect(starts(allDay("2026-12-15", { freq: "daily", interval: 1, ends: { until: "2026-12-18" } }), days("2026-12-13", "2026-12-26"))).toEqual([
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
    ]);
  });

  it("skips months without the 31st, and falls on the nth or the last weekday", () => {
    const range = days("2027-01-01", "2027-06-30");
    expect(starts(allDay("2027-01-31", { freq: "monthly", interval: 1, monthly: { day: 31 }, ends: never }), range)).toEqual(["2027-01-31", "2027-03-31", "2027-05-31"]);
    expect(starts(allDay("2026-12-15", { freq: "monthly", interval: 1, monthly: { nth: 3, weekday: 2 }, ends: never }), days("2026-12-01", "2027-02-28"))).toEqual([
      "2026-12-15",
      "2027-01-19",
      "2027-02-16",
    ]);
    expect(starts(allDay("2026-12-25", { freq: "monthly", interval: 1, monthly: { nth: -1, weekday: 5 }, ends: never }), days("2026-12-01", "2027-02-28"))).toEqual([
      "2026-12-25",
      "2027-01-29",
      "2027-02-26",
    ]);
  });

  it("puts February 29 in leap years only", () => {
    expect(starts(allDay("2028-02-29", { freq: "yearly", interval: 1, ends: never }), days("2028-01-01", "2033-12-31"))).toEqual(["2028-02-29", "2032-02-29"]);
  });

  it("does every weekday, and every 2 weeks on Monday and Wednesday 6 times", () => {
    expect(starts(allDay("2026-12-18", { freq: "weekly", interval: 1, days: [1, 2, 3, 4, 5], ends: never }), days("2026-12-18", "2026-12-28"))).toEqual([
      "2026-12-18",
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
      "2026-12-28",
    ]);
    expect(starts(allDay("2026-12-14", { freq: "weekly", interval: 2, days: [1, 3], ends: { count: 6 } }), days("2026-12-01", "2027-03-01"))).toEqual([
      "2026-12-14",
      "2026-12-16",
      "2026-12-28",
      "2026-12-30",
      "2027-01-11",
      "2027-01-13",
    ]);
  });

  it("starts mid-series without walking from the beginning, skips the keys given, and stops at 1,000", () => {
    const daily = allDay("2020-01-01", { freq: "daily", interval: 1, ends: never });
    expect(starts(daily, days("2026-12-13", "2026-12-19"), new Set(["2026-12-15"]))).toEqual(["2026-12-13", "2026-12-14", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"]);
    expect(occurrences(daily, days("2021-01-01", "2025-12-31"))).toHaveLength(1000);
  });

  it("draws a multi-day all-day occurrence that began before the range", () => {
    const s = allDay("2026-12-11", { freq: "weekly", interval: 1, days: [5], ends: never }, "2026-12-14");
    expect(starts(s, days("2026-12-13", "2026-12-19"))).toEqual(["2026-12-11", "2026-12-18"]);
  });
});

describe("isOccurrence, lastOccurrenceDay and splitSeries", () => {
  it("knows a series' own keys", () => {
    expect(isOccurrence(tuesdays(), "2027-03-16T13:00:00.000Z")).toBe(true);
    expect(isOccurrence(tuesdays(), "2027-03-16T14:00:00.000Z")).toBe(false);
    expect(isOccurrence(tuesdays({ ends: { count: 2 } }), "2026-12-29T14:00:00.000Z")).toBe(false);
    expect(isOccurrence(allDay("2026-12-15", { freq: "daily", interval: 1, ends: never }), "2026-12-14")).toBe(false);
  });

  it("gives one occurrence by its key, with its own times, or null for a key that isn't one", () => {
    // After the clocks change in March, 9 AM in New York is 13:00 UTC, and the hour still lasts an hour.
    expect(occurrenceAt(tuesdays(), "2027-03-16T13:00:00.000Z")).toEqual({
      key: "2027-03-16T13:00:00.000Z",
      startsAt: "2027-03-16T13:00:00.000Z",
      endsAt: "2027-03-16T14:00:00.000Z",
      startDate: null,
      endDate: null,
    });
    expect(occurrenceAt(allDay("2026-12-15", { freq: "daily", interval: 1, ends: never }, "2026-12-17"), "2026-12-20")).toEqual({
      key: "2026-12-20",
      startsAt: null,
      endsAt: null,
      startDate: "2026-12-20",
      endDate: "2026-12-22",
    });
    expect(occurrenceAt(tuesdays(), "2027-03-17T13:00:00.000Z")).toBeNull();
    expect(occurrenceAt(tuesdays(), "not a time")).toBeNull();
  });

  it("gives the last day an occurrence can touch, or null for a series that never ends", () => {
    expect(lastOccurrenceDay(tuesdays())).toBeNull();
    expect(lastOccurrenceDay(tuesdays({ ends: { count: 3 } }))).toBe("2026-12-29");
    expect(lastOccurrenceDay(allDay("2026-12-15", { freq: "daily", interval: 1, ends: { until: "2026-12-18" } }, "2026-12-17"))).toBe("2026-12-19");
  });

  it("splits a 10-time series at its fourth occurrence into 3 and 7, and an open one at a day", () => {
    const s = allDay("2026-12-01", { freq: "daily", interval: 1, ends: { count: 10 } });
    expect(splitSeries(s, "2026-12-04")).toEqual({
      before: { freq: "daily", interval: 1, ends: { count: 3 } },
      after: { freq: "daily", interval: 1, ends: { count: 7 } },
    });
    expect(splitSeries(tuesdays(), "2027-01-05T14:00:00.000Z")).toEqual({
      before: { freq: "weekly", interval: 1, days: [2], ends: { until: "2027-01-04" } },
      after: { freq: "weekly", interval: 1, days: [2], ends: never },
    });
    // At the first occurrence nothing comes before.
    expect(splitSeries(s, "2026-12-01").before).toBeNull();
  });
});

describe("shiftSeries", () => {
  it("moves a series as one of its occurrences moved: the same days later, at the new clock time, for the new length", () => {
    // The March 16 occurrence (after the clocks change) moved to Wednesday 11 AM to 12:30 PM: the series now starts on
    // Wednesday Dec 16 at 11 AM in New York (16:00 UTC in winter).
    expect(shiftSeries(tuesdays(), "2027-03-16T13:00:00.000Z", { startsAt: "2027-03-17T15:00:00.000Z", endsAt: "2027-03-17T16:30:00.000Z" })).toEqual({
      startsAt: "2026-12-16T16:00:00.000Z",
      endsAt: "2026-12-16T17:30:00.000Z",
    });
    // In a new zone, the clock time is read there.
    expect(shiftSeries(tuesdays(), "2026-12-22T14:00:00.000Z", { startsAt: "2026-12-22T15:00:00.000Z", endsAt: "2026-12-22T16:00:00.000Z" }, "America/Chicago")).toEqual({
      startsAt: "2026-12-15T15:00:00.000Z",
      endsAt: "2026-12-15T16:00:00.000Z",
    });
    expect(shiftSeries(allDay("2026-12-15", { freq: "weekly", interval: 1, ends: never }), "2026-12-22", { startDate: "2026-12-24", endDate: "2026-12-26" })).toEqual({
      startDate: "2026-12-17",
      endDate: "2026-12-19",
    });
  });
});

describe("followDay", () => {
  it("moves a rule's weekdays and monthly day with its series, and leaves daily and yearly rules alone", () => {
    const weekly = (days: number[]): Repeat => ({ freq: "weekly", interval: 1, days, ends: never });
    const monthly = (on: Repeat["monthly"]): Repeat => ({ freq: "monthly", interval: 1, monthly: on, ends: never });
    expect(followDay(weekly([2]), "2026-12-15", "2026-12-16")).toEqual(weekly([3]));
    expect(followDay(weekly([1, 3]), "2026-12-14", "2026-12-15")).toEqual(weekly([2, 4]));
    expect(followDay(weekly([6]), "2026-12-19", "2026-12-20")).toEqual(weekly([0]));
    expect(followDay(monthly({ day: 15 }), "2026-12-15", "2026-12-17")).toEqual(monthly({ day: 17 }));
    expect(followDay(monthly({ nth: 3, weekday: 2 }), "2026-12-15", "2026-12-16")).toEqual(monthly({ nth: 3, weekday: 3 }));
    expect(followDay(monthly({ nth: -1, weekday: 2 }), "2026-12-29", "2026-12-30")).toEqual(monthly({ nth: -1, weekday: 3 }));
    const daily: Repeat = { freq: "daily", interval: 1, ends: never };
    expect(followDay(daily, "2026-12-15", "2026-12-18")).toBe(daily);
  });
});

describe("repeatPresets and describeRepeat", () => {
  const labels = (day: string) => repeatPresets(day).map((p) => p.label);

  it("offers Google's menu for the start day", () => {
    expect(labels("2026-12-15")).toEqual(["Daily", "Weekly on Tuesday", "Monthly on the third Tuesday", "Annually on December 15", "Every weekday (Monday to Friday)"]);
    // A fifth Tuesday is the last; a fourth that's also the last offers both.
    expect(labels("2026-12-29")).toContain("Monthly on the last Tuesday");
    expect(labels("2026-12-29").some((l) => l.includes("fifth"))).toBe(false);
    expect(labels("2027-02-23")).toEqual(expect.arrayContaining(["Monthly on the fourth Tuesday", "Monthly on the last Tuesday"]));
    expect(repeatPresets("2026-12-15")[2]!.rule).toEqual({ freq: "monthly", interval: 1, monthly: { nth: 3, weekday: 2 }, ends: never });
  });

  it("says how a series repeats", () => {
    expect(describeRepeat({ freq: "daily", interval: 1, ends: never }, "2026-12-15")).toBe("Daily");
    expect(describeRepeat({ freq: "daily", interval: 3, ends: never }, "2026-12-15")).toBe("Every 3 days");
    expect(describeRepeat({ freq: "weekly", interval: 1, ends: never }, "2026-12-15")).toBe("Weekly on Tuesday");
    expect(describeRepeat({ freq: "weekly", interval: 2, days: [1, 3], ends: { count: 6 } }, "2026-12-14")).toBe("Every 2 weeks on Monday and Wednesday, 6 times");
    expect(describeRepeat({ freq: "weekly", interval: 1, days: [1, 3, 5], ends: never }, "2026-12-14")).toBe("Weekly on Monday, Wednesday and Friday");
    expect(describeRepeat({ freq: "weekly", interval: 1, days: [1, 2, 3, 4, 5], ends: never }, "2026-12-14")).toBe("Every weekday");
    expect(describeRepeat({ freq: "monthly", interval: 1, monthly: { nth: 3, weekday: 2 }, ends: { until: "2027-03-31" } }, "2026-12-15")).toBe(
      "Monthly on the third Tuesday, until Mar 31, 2027",
    );
    expect(describeRepeat({ freq: "monthly", interval: 1, ends: never }, "2026-12-15")).toBe("Monthly on day 15");
    expect(describeRepeat({ freq: "monthly", interval: 3, monthly: { nth: -1, weekday: 5 }, ends: never }, "2026-12-25")).toBe("Every 3 months on the last Friday");
    expect(describeRepeat({ freq: "yearly", interval: 1, ends: never }, "2026-12-15")).toBe("Annually on December 15");
    expect(describeRepeat({ freq: "yearly", interval: 2, ends: { count: 1 } }, "2026-12-15")).toBe("Every 2 years on December 15, once");
  });
});
