import { zonedTime } from "@spector/core";
import { describe, expect, it } from "vitest";
import { dayCheckOf, daysAhead, openTimes, type DayReading, type PersonDay } from "./day";

const timeZone = "America/New_York";
const hours = { start: "09:00", end: "17:00", days: [1, 2, 3, 4, 5], timeZone };
// A Wednesday.
const r: DayReading = { minutes: 30, timeZone, now: { date: "2026-12-23", time: "15:10" }, you: "dana" };
const day = "2026-12-28";
const busy = (from: string, to: string, away = false, date = day) => ({ from: zonedTime(date, from, timeZone), to: zonedTime(date, to, timeZone), away });
const dana = (...b: PersonDay["busy"]): PersonDay => ({ id: "dana", name: "Dana Okafor", hours, busy: b });
const sam = (...b: PersonDay["busy"]): PersonDay => ({ id: "sam", name: "Sam Reyes", hours, busy: b });

describe("dayCheckOf", () => {
  it("is free when nobody has anything then", () => {
    expect(dayCheckOf(day, "10:00", [dana(), sam(busy("14:00", "15:00"))], r).busy).toBeNull();
  });

  it("says who is busy and until when, and the nearest times that would do", () => {
    const check = dayCheckOf(day, "14:00", [dana(), sam(busy("13:30", "15:00"))], r);
    expect(check).toEqual({ busy: { name: "Sam Reyes", until: "15:00", away: false }, free: ["13:00", "15:00", "12:30"] });
  });

  it("calls the member You, and names whoever is held up the longest", () => {
    expect(dayCheckOf(day, "14:00", [dana(busy("14:00", "14:30")), sam(busy("13:30", "15:00"))], r).busy!.name).toBe("Sam Reyes");
    expect(dayCheckOf(day, "14:00", [dana(busy("14:00", "16:00")), sam(busy("13:30", "15:00"))], r).busy!.name).toBe("You");
  });

  it("puts out of office first, and leaves an end on another day unsaid", () => {
    const away = { from: zonedTime(day, "00:00", timeZone), to: zonedTime("2026-12-30", "00:00", timeZone), away: true };
    expect(dayCheckOf(day, "14:00", [dana(busy("14:00", "18:00")), sam(away)], r)).toEqual({ busy: { name: "Sam Reyes", until: null, away: true }, free: [] });
  });

  it("offers nothing that has gone by", () => {
    expect(dayCheckOf("2026-12-23", "15:30", [dana(busy("15:15", "16:00", false, "2026-12-23"))], r).free).toEqual(["16:00", "16:30"]);
    expect(dayCheckOf("2026-12-22", "15:30", [dana()], r).free).toEqual([]);
  });
});

describe("the times offered", () => {
  it("are on three working days, from today while there is some of it left", () => {
    expect(daysAhead({ date: "2026-12-23", time: "15:10" })).toEqual(["2026-12-23", "2026-12-24", "2026-12-25"]);
    expect(daysAhead({ date: "2026-12-23", time: "17:00" })).toEqual(["2026-12-24", "2026-12-25", "2026-12-28"]);
    expect(daysAhead({ date: "2026-12-26", time: "09:00" })).toEqual(["2026-12-28", "2026-12-29", "2026-12-30"]);
  });

  it("are one each morning and afternoon that everyone could do", () => {
    const people = [dana(busy("09:00", "10:00")), sam(busy("13:00", "14:30"))];
    expect(openTimes([{ date: day, people }], r)).toEqual([
      { date: day, time: "10:00", note: "You're both free" },
      { date: day, time: "14:30", note: "You're both free" },
    ]);
    expect(openTimes([{ date: "2026-12-23", people: [dana()] }], r)).toEqual([{ date: "2026-12-23", time: "15:15", note: "You're free" }]);
  });
});
