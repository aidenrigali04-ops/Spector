import { describe, expect, it } from "vitest";
import { zonedParts } from "../crm/time";
import { findWhen } from "./when";

const NY = "America/New_York";
// Tuesday, December 22, 2026, 4:10 PM in New York.
const now = new Date("2026-12-22T21:10:00Z");
/** What's left of the text, and the time on the firm's clocks. */
const read = (text: string, at = now) => {
  const w = findWhen(text, at, NY);
  if (!w || w === "past") return w;
  const { date, time } = zonedParts(new Date(w.at), NY);
  return `${w.rest} | ${date} ${time}`;
};

describe("findWhen", () => {
  it("counts from now", () => {
    expect(read("call the clerk in 20 minutes")).toBe("call the clerk | 2026-12-22 16:30");
    expect(read("call the clerk in 5 min")).toBe("call the clerk | 2026-12-22 16:15");
    expect(read("in an hour call the clerk")).toBe("call the clerk | 2026-12-22 17:10");
    expect(read("call the clerk in half an hour")).toBe("call the clerk | 2026-12-22 16:40");
    expect(read("call the clerk in 3 days")).toBe("call the clerk | 2026-12-25 16:10");
    expect(read("call the clerk in a week")).toBe("call the clerk | 2026-12-29 16:10");
  });

  it("starts a day at nine when it has no time", () => {
    expect(read("call the clerk tomorrow")).toBe("call the clerk | 2026-12-23 09:00");
    expect(read("call the clerk Friday")).toBe("call the clerk | 2026-12-25 09:00");
    expect(read("call the clerk next week")).toBe("call the clerk | 2026-12-28 09:00");
    expect(read("call the clerk today")).toBe("call the clerk | 2026-12-22 17:00");
    expect(read("call the clerk today", new Date("2026-12-22T23:00:00Z"))).toBe("past");
    expect(read("call the clerk on Jan 5")).toBe("call the clerk | 2027-01-05 09:00");
  });

  it("takes a day and a time in either order", () => {
    for (const text of ["call Sam tomorrow at 9:30", "call Sam tomorrow 9:30 am", "call Sam at 9:30 tomorrow", "call Sam 9:30am tomorrow", "tomorrow at 9:30 a.m. call Sam"]) expect(read(text)).toBe("call Sam | 2026-12-23 09:30");
    expect(read("file the reply on January 5th at 2pm")).toBe("file the reply | 2027-01-05 14:00");
    expect(read("file the reply on Jan 5, 2028 at noon")).toBe("file the reply | 2028-01-05 12:00");
    expect(read("file the reply 1/5 at 2:15pm")).toBe("file the reply | 2027-01-05 14:15");
    expect(read("file the reply on 2027-01-05 at 14:15")).toBe("file the reply | 2027-01-05 14:15");
  });

  it("reads an hour alone as office hours", () => {
    expect(read("call Sam tomorrow at 9")).toBe("call Sam | 2026-12-23 09:00");
    expect(read("call Sam tomorrow at 2")).toBe("call Sam | 2026-12-23 14:00");
    expect(read("call Sam tomorrow at 12")).toBe("call Sam | 2026-12-23 12:00");
    expect(read("call Sam tonight at 9")).toBe("call Sam | 2026-12-22 21:00");
    expect(read("call Sam tomorrow evening")).toBe("call Sam | 2026-12-23 18:00");
    expect(read("call Sam Friday morning")).toBe("call Sam | 2026-12-25 09:00");
  });

  it("takes a time that has passed today as tomorrow's", () => {
    expect(read("call Sam at 5")).toBe("call Sam | 2026-12-22 17:00");
    expect(read("call Sam at 3")).toBe("call Sam | 2026-12-23 15:00");
    expect(read("call Sam at midnight")).toBe("call Sam | 2026-12-23 00:00");
  });

  it("knows this Friday from next Friday, and today's own weekday by its time", () => {
    expect(read("call Sam next Friday")).toBe("call Sam | 2027-01-01 09:00");
    expect(read("call Sam next Monday")).toBe("call Sam | 2026-12-28 09:00");
    expect(read("call Sam Tuesday at 5pm")).toBe("call Sam | 2026-12-22 17:00");
    expect(read("call Sam Tuesday")).toBe("call Sam | 2026-12-29 09:00");
  });

  it("goes to next year for a date that has passed, unless it says which", () => {
    expect(read("renew on March 1")).toBe("renew | 2027-03-01 09:00");
    expect(read("renew on December 21")).toBe("renew | 2027-12-21 09:00");
    expect(read("renew on December 21, 2026")).toBe("past");
    expect(read("call Sam today at 9am")).toBe("past");
  });

  it("takes the time at the end when the text has another date in it", () => {
    expect(read("call Sam about the May 5 hearing tomorrow")).toBe("call Sam about the May 5 hearing | 2026-12-23 09:00");
    expect(read("Friday at 2pm call Sam about page 9")).toBe("call Sam about page 9 | 2026-12-25 14:00");
  });

  it("keeps a deadline in the text", () => {
    expect(read("file the motion by Friday")).toBe("file the motion by Friday | 2026-12-25 09:00");
  });

  it("finds nothing where there's no time", () => {
    for (const text of ["file the motion", "review page 9", "prepare for Friday's hearing", "read section 5", "pay on February 30", "call at 25:00", "", "ask Sam in court"]) expect(read(text)).toBeNull();
  });

  it("may be nothing but a time", () => {
    expect(read("tomorrow at 9")).toBe(" | 2026-12-23 09:00");
  });

  it("keeps the time of day when the clocks change", () => {
    // Saturday, March 13, 2027: summer time starts that night.
    expect(read("call Sam tomorrow at 9", new Date("2027-03-13T17:00:00Z"))).toBe("call Sam | 2027-03-14 09:00");
    expect(read("call Sam in 2 days", new Date("2027-03-13T17:00:00Z"))).toBe("call Sam | 2027-03-15 12:00");
  });
});
