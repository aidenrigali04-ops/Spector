import { describe, expect, it } from "vitest";
import { parseEventInput } from "./event-input";

const MATTER = "5eed0000-0000-4000-8000-0000000000a1";
const SAM = "5eed0000-0000-4000-8000-0000000000b1";
const DEV = "5eed0000-0000-4000-8000-0000000000b2";

const timed = {
  kind: "meeting",
  title: "  Strategy call  ",
  allDay: false,
  startsAt: "2026-12-09T19:00:00.000Z",
  endsAt: "2026-12-09T20:00:00.000Z",
  timeZone: "America/New_York",
};

describe("parseEventInput", () => {
  it("trims text, turns blank text into nothing, and keeps the rest", () => {
    const r = parseEventInput({ ...timed, location: "   ", description: " Bring the draft. ", matterId: MATTER });
    expect(r).toEqual({
      ok: true,
      value: {
        kind: "meeting",
        title: "Strategy call",
        allDay: false,
        startsAt: "2026-12-09T19:00:00.000Z",
        endsAt: "2026-12-09T20:00:00.000Z",
        startDate: null,
        endDate: null,
        timeZone: "America/New_York",
        location: null,
        videoUrl: null,
        clientId: null,
        matterId: MATTER,
        visibility: "default",
        description: "Bring the draft.",
        court: null,
        judge: null,
        courtroom: null,
        deponent: null,
        courtReporter: null,
        responsibleId: null,
        backupId: null,
        rule: null,
        triggerEvent: null,
        triggerDate: null,
        countDays: null,
        critical: false,
        jurisdiction: null,
        triggerSource: null,
        guestIds: [],
        declineInvites: null,
        declineNote: null,
        recurrence: null,
      },
    });
  });

  it("names the field that's wrong, in words", () => {
    expect(parseEventInput({ ...timed, title: "   " })).toEqual({ ok: false, field: "title", message: "Add a title" });
    expect(parseEventInput({ ...timed, endsAt: "2026-12-09T18:00:00.000Z" })).toEqual({ ok: false, field: "when", message: "Ends before it starts" });
    expect(parseEventInput({ ...timed, videoUrl: "http://meet.example/abc" })).toEqual({ ok: false, field: "videoUrl", message: "Use an https link" });
  });

  it("keeps to the database's limits", () => {
    expect(parseEventInput({ ...timed, title: "x".repeat(301) })).toMatchObject({ ok: false, field: "title" });
    expect(parseEventInput({ ...timed, location: "x".repeat(501) })).toMatchObject({ ok: false, field: "location" });
    expect(parseEventInput({ ...timed, kind: "lunch" })).toMatchObject({ ok: false, field: "kind" });
    expect(parseEventInput({ ...timed, timeZone: "Mars/Olympus" })).toMatchObject({ ok: false, field: "timeZone" });
    expect(parseEventInput({ ...timed, matterId: "not-an-id" })).toMatchObject({ ok: false, field: "matterId" });
  });

  it("takes an all-day event by its dates, the end being the day after the last", () => {
    const r = parseEventInput({ ...timed, allDay: true, startsAt: null, endsAt: null, startDate: "2026-12-09", endDate: "2026-12-10" });
    expect(r).toMatchObject({ ok: true, value: { allDay: true, startDate: "2026-12-09", endDate: "2026-12-10", startsAt: null, endsAt: null } });
    expect(parseEventInput({ ...timed, allDay: true, startDate: "2026-12-09", endDate: "2026-12-09" })).toEqual({
      ok: false,
      field: "when",
      message: "Ends before it starts",
    });
  });

  it("keeps a kind's details only for that kind: a meeting has no judge", () => {
    const details = { court: "Superior Court of New Jersey", judge: "Hon. R. Alvarez", courtroom: "4B", deponent: "J. Doe", courtReporter: "A. Smith" };
    const meeting = parseEventInput({ ...timed, ...details });
    expect(meeting).toMatchObject({ ok: true, value: { court: null, judge: null, courtroom: null, deponent: null, courtReporter: null } });
    const hearing = parseEventInput({ ...timed, kind: "hearing", ...details });
    expect(hearing).toMatchObject({ ok: true, value: { court: details.court, judge: details.judge, courtroom: "4B", deponent: null } });
    const deposition = parseEventInput({ ...timed, kind: "deposition", ...details });
    expect(deposition).toMatchObject({ ok: true, value: { court: null, deponent: "J. Doe", courtReporter: "A. Smith" } });
  });

  it("refuses something that isn't an event at all", () => {
    expect(parseEventInput(null)).toMatchObject({ ok: false });
    expect(parseEventInput("meeting")).toMatchObject({ ok: false });
  });

  describe("a deadline", () => {
    const due = { ...timed, kind: "deadline", allDay: true, startsAt: null, endsAt: null, startDate: "2026-12-11", endDate: "2026-12-12" };
    const trigger = { triggerEvent: "  Motion served ", triggerDate: "2026-11-20", countDays: 21 };

    it("keeps its people, rule and trigger, trimmed", () => {
      expect(parseEventInput({ ...due, responsibleId: SAM, backupId: DEV, rule: " Fed. R. Civ. P. 12(a) ", ...trigger })).toMatchObject({
        ok: true,
        value: { responsibleId: SAM, backupId: DEV, rule: "Fed. R. Civ. P. 12(a)", triggerEvent: "Motion served", triggerDate: "2026-11-20", countDays: 21 },
      });
    });

    it("is critical when counted or ticked, and keeps its jurisdiction and trigger source (7a)", () => {
      expect(parseEventInput({ ...due, ...trigger, critical: false, jurisdiction: " S.D.N.Y. ", triggerSource: " Proof of service, Dkt. 4 " })).toMatchObject({
        ok: true,
        value: { critical: true, jurisdiction: "S.D.N.Y.", triggerSource: "Proof of service, Dkt. 4" },
      });
      expect(parseEventInput({ ...due, critical: true })).toMatchObject({ ok: true, value: { critical: true } });
      expect(parseEventInput(due)).toMatchObject({ ok: true, value: { critical: false } });
      expect(parseEventInput({ ...timed, critical: true, jurisdiction: "S.D.N.Y." })).toMatchObject({ ok: true, value: { critical: false, jurisdiction: null } });
      expect(parseEventInput({ ...due, triggerSource: "Dkt. 4" })).toEqual({ ok: false, field: "triggerEvent", message: "Name what it counts from" });
      expect(parseEventInput({ ...due, jurisdiction: "x".repeat(201) })).toEqual({ ok: false, field: "jurisdiction", message: "Keep the jurisdiction to 200 characters" });
    });

    it("leaves the responsible attorney to the server when none is chosen", () => {
      expect(parseEventInput(due)).toMatchObject({ ok: true, value: { responsibleId: null, backupId: null } });
    });

    it("names the field that's wrong", () => {
      expect(parseEventInput({ ...due, responsibleId: "someone" })).toEqual({ ok: false, field: "responsibleId", message: "Choose who's responsible" });
      expect(parseEventInput({ ...due, responsibleId: SAM, backupId: SAM })).toEqual({ ok: false, field: "backupId", message: "Choose a different backup" });
      expect(parseEventInput({ ...due, visibility: "private", backupId: DEV })).toEqual({
        ok: false,
        field: "visibility",
        message: "A deadline that names someone else can't be private",
      });
      expect(parseEventInput({ ...due, triggerDate: "2026-11-20" })).toEqual({ ok: false, field: "triggerEvent", message: "Name what it counts from" });
      expect(parseEventInput({ ...due, triggerEvent: "Motion served" })).toEqual({ ok: false, field: "triggerDate", message: "Choose the trigger date" });
      expect(parseEventInput({ ...due, countDays: 21 })).toEqual({ ok: false, field: "triggerDate", message: "Choose the trigger date" });
      for (const countDays of [0, 1000, -1000, 1.5, "21"]) {
        expect(parseEventInput({ ...due, ...trigger, countDays })).toEqual({ ok: false, field: "countDays", message: "Count whole days, up to 999" });
      }
      expect(parseEventInput({ ...due, rule: "x".repeat(501) })).toMatchObject({ ok: false, field: "rule" });
      expect(parseEventInput({ ...due, triggerEvent: "x".repeat(201), triggerDate: "2026-11-20" })).toMatchObject({ ok: false, field: "triggerEvent" });
    });

    it("is cleared from every other kind", () => {
      expect(parseEventInput({ ...timed, responsibleId: SAM, backupId: DEV, rule: "Rule 7.1", ...trigger })).toMatchObject({
        ok: true,
        value: { responsibleId: null, backupId: null, rule: null, triggerEvent: null, triggerDate: null, countDays: null },
      });
    });
  });

  describe("guests and out of office", () => {
    it("keeps a meeting's guests, once each and up to 50; a deadline and out of office take none", () => {
      expect(parseEventInput({ ...timed, guestIds: [SAM, DEV] })).toMatchObject({ ok: true, value: { guestIds: [SAM, DEV] } });
      expect(parseEventInput(timed)).toMatchObject({ ok: true, value: { guestIds: [] } });
      expect(parseEventInput({ ...timed, guestIds: [SAM, SAM] })).toEqual({ ok: false, field: "guestIds", message: "Each guest once" });
      expect(parseEventInput({ ...timed, guestIds: ["someone"] })).toEqual({ ok: false, field: "guestIds", message: "Choose guests from the firm" });
      expect(parseEventInput({ ...timed, guestIds: SAM })).toEqual({ ok: false, field: "guestIds", message: "Choose guests from the firm" });
      const many = Array.from({ length: 51 }, (_, i) => `5eed0000-0000-4000-8000-${String(i).padStart(12, "0")}`);
      expect(parseEventInput({ ...timed, guestIds: many })).toEqual({ ok: false, field: "guestIds", message: "Up to 50 guests" });
      expect(parseEventInput({ ...timed, kind: "deadline", guestIds: [SAM] })).toMatchObject({ ok: true, value: { guestIds: [] } });
      expect(parseEventInput({ ...timed, kind: "out_of_office", guestIds: [SAM] })).toMatchObject({ ok: true, value: { guestIds: [] } });
    });

    it("out of office declines new invitations unless turned off, with its message; another kind has neither", () => {
      expect(parseEventInput({ ...timed, kind: "out_of_office", declineNote: "  Back Monday.  " })).toMatchObject({
        ok: true,
        value: { declineInvites: true, declineNote: "Back Monday." },
      });
      expect(parseEventInput({ ...timed, kind: "out_of_office", declineInvites: false })).toMatchObject({ ok: true, value: { declineInvites: false, declineNote: null } });
      expect(parseEventInput({ ...timed, declineInvites: true, declineNote: "Away" })).toMatchObject({ ok: true, value: { declineInvites: null, declineNote: null } });
      expect(parseEventInput({ ...timed, kind: "out_of_office", declineNote: "x".repeat(301) })).toMatchObject({ ok: false, field: "declineNote" });
    });
  });

  describe("recurrence", () => {
    it("keeps a meeting's rule in its one written form; a deadline and out of office don't repeat", () => {
      expect(parseEventInput({ ...timed, recurrence: "rrule:freq=weekly;byday=we" })).toMatchObject({ ok: true, value: { recurrence: "FREQ=WEEKLY;BYDAY=WE" } });
      expect(parseEventInput(timed)).toMatchObject({ ok: true, value: { recurrence: null } });
      expect(parseEventInput({ ...timed, recurrence: "" })).toMatchObject({ ok: true, value: { recurrence: null } });
      expect(parseEventInput({ ...timed, kind: "deadline", recurrence: "FREQ=DAILY" })).toMatchObject({ ok: true, value: { recurrence: null } });
      expect(parseEventInput({ ...timed, kind: "out_of_office", recurrence: "FREQ=DAILY" })).toMatchObject({ ok: true, value: { recurrence: null } });
    });

    it("refuses a rule outside the menu's, and one that ends before the event starts", () => {
      const refused = { ok: false, field: "recurrence", message: "Choose how it repeats" };
      expect(parseEventInput({ ...timed, recurrence: "FREQ=HOURLY" })).toEqual(refused);
      expect(parseEventInput({ ...timed, recurrence: 7 })).toEqual(refused);
      expect(parseEventInput({ ...timed, recurrence: "FREQ=DAILY;UNTIL=20261201" })).toEqual({ ok: false, field: "recurrence", message: "Ends before it starts" });
    });
  });
});
