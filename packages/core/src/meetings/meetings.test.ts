import { describe, expect, it } from "vitest";
import { canRecord, consentCount, consentStanding, groupByDay, meetingFields, meetingView, nextHalfHour, parseMeetingInput, parseMeetingView, parseParticipantInput, sortForView, standingLabel } from "./index";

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

describe("consent", () => {
  const r = (purpose: "transcription" | "ai_use" | "sharing", decision: "granted" | "refused" | "withdrawn", decidedAt: string) => ({
    purpose,
    decision,
    decidedAt,
    noticeVersion: "2026-12",
    recordedBy: "u",
  });

  it("each purpose stands on its latest decision, and no record is no consent", () => {
    const s = consentStanding([r("transcription", "withdrawn", "2026-12-10T15:20:00Z"), r("transcription", "granted", "2026-12-10T14:55:00Z"), r("ai_use", "refused", "2026-12-10T15:00:00Z")]);
    expect(s.transcription).toMatchObject({ state: "withdrawn", at: "2026-12-10T15:20:00Z" });
    expect(s.ai_use.state).toBe("refused");
    expect(s.sharing).toEqual({ state: "none" });
    expect(standingLabel(s.transcription, NY)).toBe("Withdrawn Dec 10, 10:20 AM");
    expect(standingLabel(s.sharing, NY)).toBe("No consent recorded");
  });

  it("only given consent can be withdrawn, and only granted consent counts", () => {
    expect(canRecord({ state: "none" }, "withdrawn")).toBe(false);
    expect(canRecord({ state: "refused", at: "x", noticeVersion: "v", recordedBy: "u" }, "withdrawn")).toBe(false);
    expect(canRecord({ state: "granted", at: "x", noticeVersion: "v", recordedBy: "u" }, "withdrawn")).toBe(true);
    const people = [{ consent: consentStanding([r("transcription", "granted", "2026-12-10T15:00:00Z")]) }, { consent: consentStanding([]) }];
    expect(consentCount(people, "transcription")).toBe(1);
  });
});

describe("parseParticipantInput", () => {
  it("takes a member or a named guest, invited unless said otherwise", () => {
    const userId = "00000000-0000-4000-8000-000000000001";
    expect(parseParticipantInput({ kind: "member", userId })).toEqual({ ok: true, value: { kind: "member", userId, invited: true } });
    expect(parseParticipantInput({ kind: "guest", name: " Jordan ", email: "", invited: false })).toEqual({ ok: true, value: { kind: "guest", name: "Jordan", email: null, invited: false } });
    expect(parseParticipantInput({ kind: "guest", name: "", email: null })).toMatchObject({ ok: false });
    expect(parseParticipantInput({ kind: "guest", name: "J", email: "nope" })).toMatchObject({ ok: false, message: "Check the email address" });
    expect(parseParticipantInput({ kind: "member", userId: "x" })).toMatchObject({ ok: false });
  });
});
