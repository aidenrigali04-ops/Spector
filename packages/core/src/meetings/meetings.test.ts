import { describe, expect, it } from "vitest";
import { groupByDay, meetingFields, meetingView, nextHalfHour, parseMeetingInput, parseMeetingView, sortForView } from "./index";

const NY = "America/New_York";
const now = new Date("2026-12-10T17:00:00Z"); // noon in New York

describe("meetingView", () => {
  it("a scheduled meeting is upcoming until it ends, then needs review; its time passing never completes it", () => {
    expect(meetingView({ state: "scheduled", endsAt: "2026-12-10T18:00:00Z" }, now)).toBe("upcoming");
    expect(meetingView({ state: "scheduled", endsAt: "2026-12-10T17:00:00Z" }, now)).toBe("review");
    expect(meetingView({ state: "scheduled", endsAt: "2026-12-01T17:00:00Z" }, now)).toBe("review");
  });

  it("completed and canceled meetings are done", () => {
    expect(meetingView({ state: "completed", endsAt: "2026-12-01T17:00:00Z" }, now)).toBe("completed");
    expect(meetingView({ state: "canceled", endsAt: "2026-12-20T17:00:00Z" }, now)).toBe("completed");
  });

  it("an unknown view in the address is Upcoming", () => {
    expect(parseMeetingView("review")).toBe("review");
    expect(parseMeetingView("nope")).toBe("upcoming");
    expect(parseMeetingView(undefined)).toBe("upcoming");
  });
});

describe("lists", () => {
  const a = { id: "a", startsAt: "2026-12-11T15:00:00Z" };
  const b = { id: "b", startsAt: "2026-12-11T19:00:00Z" };
  const c = { id: "c", startsAt: "2026-12-12T03:00:00Z" }; // Dec 11, 10 PM in New York

  it("upcoming runs soonest first; the others most recent first", () => {
    expect(sortForView("upcoming", [c, a, b]).map((m) => m.id)).toEqual(["a", "b", "c"]);
    expect(sortForView("review", [a, c, b]).map((m) => m.id)).toEqual(["c", "b", "a"]);
  });

  it("groups by the day on the firm's clocks", () => {
    expect(groupByDay([a, b, c], NY)).toEqual([{ date: "2026-12-11", meetings: [a, b, c] }]);
    expect(groupByDay([a, c], "UTC").map((g) => g.date)).toEqual(["2026-12-11", "2026-12-12"]);
  });
});

describe("parseMeetingInput", () => {
  const ok = { title: " Intake call ", date: "2026-12-14", start: "10:00", end: "10:30", timeZone: NY };

  it("reads the times on the meeting's clocks", () => {
    expect(parseMeetingInput(ok)).toEqual({
      ok: true,
      value: { title: "Intake call", startsAt: "2026-12-14T15:00:00.000Z", endsAt: "2026-12-14T15:30:00.000Z", timeZone: NY, matterId: null, clientId: null },
    });
  });

  it("refuses a missing title, a bad zone, a backwards time and a made-up id", () => {
    expect(parseMeetingInput({ ...ok, title: "  " })).toMatchObject({ ok: false, field: "title" });
    expect(parseMeetingInput({ ...ok, timeZone: "Mars/Olympus" })).toMatchObject({ ok: false, field: "timeZone" });
    expect(parseMeetingInput({ ...ok, end: "09:00" })).toMatchObject({ ok: false, field: "when", message: "Ends before it starts" });
    expect(parseMeetingInput({ ...ok, start: "25:00" })).toMatchObject({ ok: false, field: "when" });
    expect(parseMeetingInput({ ...ok, matterId: "matter-1" })).toMatchObject({ ok: false, field: "link" });
    expect(parseMeetingInput(null)).toMatchObject({ ok: false, field: "title" });
  });

  it("an end of midnight is the midnight the meeting runs to", () => {
    const got = parseMeetingInput({ ...ok, start: "23:30", end: "00:00" });
    expect(got.ok && [got.value.startsAt, got.value.endsAt]).toEqual(["2026-12-15T04:30:00.000Z", "2026-12-15T05:00:00.000Z"]);
    // At 11:10 PM a new meeting runs 11:30 PM to midnight, and the form sends it as it shows it.
    const late = nextHalfHour(new Date("2026-12-15T04:10:00Z"), NY);
    expect(late).toEqual({ date: "2026-12-14", start: "23:30", end: "00:00" });
    expect(parseMeetingInput({ ...ok, ...late }).ok).toBe(true);
  });

  it("keeps a matter and client id", () => {
    const matterId = "00000000-0000-4000-8000-000000000001";
    const got = parseMeetingInput({ ...ok, matterId, clientId: "" });
    expect(got.ok && got.value.matterId).toBe(matterId);
    expect(got.ok && got.value.clientId).toBeNull();
  });
});

describe("form fields", () => {
  it("a meeting's fields read back on its clocks", () => {
    expect(meetingFields({ startsAt: "2026-12-14T15:00:00Z", endsAt: "2026-12-14T15:30:00Z" }, NY)).toEqual({ date: "2026-12-14", start: "10:00", end: "10:30" });
  });

  it("a new meeting starts at the next half hour", () => {
    expect(nextHalfHour(new Date("2026-12-10T17:10:00Z"), NY)).toEqual({ date: "2026-12-10", start: "12:30", end: "13:00" });
    expect(nextHalfHour(new Date("2026-12-10T17:30:00Z"), NY)).toEqual({ date: "2026-12-10", start: "13:00", end: "13:30" });
  });
});
