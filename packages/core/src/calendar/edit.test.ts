import { describe, expect, it } from "vitest";
import { dragSpan, moveAllDay, moveTimed, resizeTimed, slotAt, timedAt } from "./edit";

const NY = "America/New_York";
const HOUR_PX = 48;

const minutesBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 60_000;

describe("slotAt", () => {
  it("snaps a point down to its 15-minute slot", () => {
    expect(slotAt(HOUR_PX * 14 + 20, HOUR_PX)).toBe(14 * 60 + 15);
    expect(slotAt(HOUR_PX * 14, HOUR_PX)).toBe(14 * 60);
  });

  it("keeps a point above or below the day inside it", () => {
    expect(slotAt(-30, HOUR_PX)).toBe(0);
    expect(slotAt(HOUR_PX * 25, HOUR_PX)).toBe(1425);
  });
});

describe("dragSpan", () => {
  it("covers both slots, whichever way the drag goes", () => {
    expect(dragSpan(14 * 60, 15 * 60 + 15)).toEqual({ start: 14 * 60, end: 15 * 60 + 30 });
    expect(dragSpan(15 * 60 + 15, 14 * 60)).toEqual({ start: 14 * 60, end: 15 * 60 + 30 });
  });

  it("is at least one slot long and never runs past midnight", () => {
    expect(dragSpan(600, 600)).toEqual({ start: 600, end: 615 });
    expect(dragSpan(1425, 1425)).toEqual({ start: 1425, end: 1440 });
  });
});

describe("timedAt", () => {
  it("keeps a click in the hour the clocks skip an hour long, on the hour after it", () => {
    // Mar 14, 2027: New York's clocks go from 2 AM to 3 AM.
    expect(timedAt("2027-03-14", 120, 180, "America/New_York")).toEqual({ startsAt: "2027-03-14T07:00:00.000Z", endsAt: "2027-03-14T08:00:00.000Z" });
    expect(timedAt("2027-03-14", 90, 150, "America/New_York")).toEqual({ startsAt: "2027-03-14T06:30:00.000Z", endsAt: "2027-03-14T07:30:00.000Z" });
  });
  it("reads the times on the firm's clocks", () => {
    expect(timedAt("2026-12-09", 14 * 60, 15 * 60 + 30, NY)).toEqual({
      startsAt: "2026-12-09T19:00:00.000Z",
      endsAt: "2026-12-09T20:30:00.000Z",
    });
  });

  it("ends at the next midnight for an end of 24:00", () => {
    expect(timedAt("2026-12-09", 23 * 60, 1440, NY).endsAt).toBe("2026-12-10T05:00:00.000Z");
  });
});

describe("moveTimed", () => {
  it("moves to another day and time, keeping the length", () => {
    const e = timedAt("2026-12-09", 14 * 60, 15 * 60, NY);
    expect(moveTimed(e, { date: "2026-12-11", start: 9 * 60 + 30 }, NY)).toEqual(timedAt("2026-12-11", 9 * 60 + 30, 10 * 60 + 30, NY));
  });

  it("keeps 60 minutes across the March 8, 2026 change to summer time", () => {
    const e = timedAt("2026-03-07", 1 * 60, 2 * 60, NY);
    const moved = moveTimed(e, { date: "2026-03-08", start: 1 * 60 + 30 }, NY);
    expect(minutesBetween(moved.startsAt, moved.endsAt)).toBe(60);
    expect(moved.startsAt).toBe("2026-03-08T06:30:00.000Z");
  });
});

describe("resizeTimed", () => {
  it("moves the end on the start's day", () => {
    const e = timedAt("2026-12-09", 14 * 60, 15 * 60, NY);
    expect(resizeTimed(e, 16 * 60 + 45, NY)).toEqual(timedAt("2026-12-09", 14 * 60, 16 * 60 + 45, NY));
  });

  it("can't end before the start: one slot is the least", () => {
    const e = timedAt("2026-12-09", 14 * 60, 15 * 60, NY);
    expect(resizeTimed(e, 13 * 60, NY)).toEqual(timedAt("2026-12-09", 14 * 60, 14 * 60 + 15, NY));
  });
});

describe("moveAllDay", () => {
  it("moves both dates by the same days", () => {
    expect(moveAllDay({ startDate: "2026-12-30", endDate: "2027-01-01" }, 3)).toEqual({ startDate: "2027-01-02", endDate: "2027-01-04" });
    expect(moveAllDay({ startDate: "2026-12-09", endDate: "2026-12-10" }, -1)).toEqual({ startDate: "2026-12-08", endDate: "2026-12-09" });
  });
});
