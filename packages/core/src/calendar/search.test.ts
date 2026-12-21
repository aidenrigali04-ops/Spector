import { describe, expect, it } from "vitest";
import { parseRule, type Series } from "./recurrence";
import { isSearching, NO_SEARCH, nearestOccurrence, parseEventSearch, searchWords } from "./search";

const SAM = "member:00000000-0000-4000-8000-0000000000a2";
const NY = "America/New_York";

describe("parseEventSearch", () => {
  it("reads the words and each filter", () => {
    expect(parseEventSearch({ q: "  motion sam ", calendar: SAM, kind: "hearing", from: "2026-12-01", to: "2026-12-31" })).toEqual({
      q: "motion sam",
      calendar: SAM,
      kind: "hearing",
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });

  it("leaves out what it can't read, and never throws", () => {
    for (const body of [null, 3, "hearing", [], { q: 4, calendar: "member:sam", kind: "party", from: "2026-02-30", to: "soon" }]) {
      expect(parseEventSearch(body)).toEqual(NO_SEARCH);
    }
  });

  it("doesn't filter by Deadlines or Tasks: a deadline is a kind, and tasks aren't events", () => {
    expect(parseEventSearch({ calendar: "deadlines" }).calendar).toBeNull();
    expect(parseEventSearch({ calendar: "tasks" }).calendar).toBeNull();
  });

  it("turns round dates given the wrong way", () => {
    expect(parseEventSearch({ from: "2026-12-31", to: "2026-12-01" })).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
  });

  it("cuts very long text at 200 characters", () => {
    expect(parseEventSearch({ q: "a".repeat(500) }).q).toHaveLength(200);
  });
});

describe("isSearching", () => {
  it("is true for words or any one filter, and not for nothing", () => {
    expect(isSearching(NO_SEARCH)).toBe(false);
    expect(isSearching({ ...NO_SEARCH, q: "lease" })).toBe(true);
    expect(isSearching({ ...NO_SEARCH, kind: "hearing" })).toBe(true);
    expect(isSearching({ ...NO_SEARCH, calendar: "me" })).toBe(true);
    expect(isSearching({ ...NO_SEARCH, to: "2026-12-31" })).toBe(true);
  });
});

describe("searchWords", () => {
  it("folds case and accents, splits on spaces, and drops repeats", () => {
    expect(searchWords("  José   MOTION motion ")).toEqual(["jose", "motion"]);
  });
  it("leaves out punctuation around a word, and keeps what's inside it", () => {
    expect(searchWords("Reyes, Sam")).toEqual(["reyes", "sam"]);
    expect(searchWords('"motion to compel" v. (2026) - 2214(b) 50%')).toEqual(["motion", "to", "compel", "v", "2026", "2214(b", "50%"]);
    expect(searchWords(" , ")).toEqual([]);
  });
  it("keeps the first eight", () => {
    expect(searchWords("a b c d e f g h i j")).toHaveLength(8);
  });
  it("gives none for blank text", () => {
    expect(searchWords("   ")).toEqual([]);
  });
});

describe("nearestOccurrence", () => {
  // Mondays at 9 AM in New York, from January 5, 2026.
  const weekly = (rule: string): Series => ({
    allDay: false,
    startsAt: "2026-01-05T14:00:00.000Z",
    endsAt: "2026-01-05T15:00:00.000Z",
    timeZone: NY,
    rule: parseRule(rule)!,
  });
  const now = "2026-12-15T17:00:00.000Z";
  const open = { from: null, to: null, now, timeZone: NY };

  it("is the next one for a series still going", () => {
    expect(nearestOccurrence(weekly("FREQ=WEEKLY"), open)?.startsAt).toBe("2026-12-21T14:00:00.000Z");
  });

  it("is the one on now, until it ends", () => {
    expect(nearestOccurrence(weekly("FREQ=WEEKLY"), { ...open, now: "2026-12-14T14:30:00.000Z" })?.startsAt).toBe("2026-12-14T14:00:00.000Z");
    expect(nearestOccurrence(weekly("FREQ=WEEKLY"), { ...open, now: "2026-12-14T15:00:00.000Z" })?.startsAt).toBe("2026-12-21T14:00:00.000Z");
  });

  it("is the last one for a series that's over", () => {
    // Mondays to March 2: daylight time hasn't started.
    expect(nearestOccurrence(weekly("FREQ=WEEKLY;UNTIL=20260302"), open)?.startsAt).toBe("2026-03-02T14:00:00.000Z");
  });

  it("is the last one of a daily series that ended long ago, however many there were", () => {
    const daily: Series = { allDay: true, startDate: "2010-01-01", endDate: "2010-01-02", timeZone: NY, rule: parseRule("FREQ=DAILY;UNTIL=20200615")! };
    expect(nearestOccurrence(daily, open)?.startDate).toBe("2020-06-15");
  });

  it("finds the next one of a series that repeats every ten years, or every 99", () => {
    expect(nearestOccurrence(weekly("FREQ=YEARLY;INTERVAL=10"), open)?.startsAt).toBe("2036-01-05T14:00:00.000Z");
    expect(nearestOccurrence(weekly("FREQ=YEARLY;INTERVAL=99"), { ...open, now: "2026-01-06T00:00:00.000Z" })?.startsAt).toBe("2125-01-05T14:00:00.000Z");
  });

  it("skips the ones changed or deleted on their own", () => {
    expect(nearestOccurrence(weekly("FREQ=WEEKLY"), open, new Set(["2026-12-21T14:00:00.000Z"]))?.startsAt).toBe("2026-12-28T14:00:00.000Z");
  });

  it("stays inside the dates asked for, the last day included", () => {
    const range = { from: "2026-12-21T05:00:00.000Z", to: "2026-12-29T05:00:00.000Z" };
    expect(nearestOccurrence(weekly("FREQ=WEEKLY"), { ...open, ...range })?.startsAt).toBe("2026-12-21T14:00:00.000Z");
    // All over by now: the last of them.
    const past = { from: "2026-11-01T04:00:00.000Z", to: "2026-12-01T05:00:00.000Z" };
    expect(nearestOccurrence(weekly("FREQ=WEEKLY"), { ...open, ...past })?.startsAt).toBe("2026-11-30T14:00:00.000Z");
  });

  it("is null when none fall in the dates, or each that does was deleted", () => {
    const tuesday = { from: "2026-12-22T05:00:00.000Z", to: "2026-12-23T05:00:00.000Z" };
    expect(nearestOccurrence(weekly("FREQ=WEEKLY"), { ...open, ...tuesday })).toBeNull();
    const monday = { from: "2026-12-21T05:00:00.000Z", to: "2026-12-22T05:00:00.000Z" };
    expect(nearestOccurrence(weekly("FREQ=WEEKLY"), { ...open, ...monday }, new Set(["2026-12-21T14:00:00.000Z"]))).toBeNull();
  });

  it("finds a leap day years off", () => {
    const leap: Series = { allDay: true, startDate: "2024-02-29", endDate: "2024-03-01", timeZone: NY, rule: parseRule("FREQ=YEARLY")! };
    expect(nearestOccurrence(leap, open)?.startDate).toBe("2028-02-29");
  });
});
