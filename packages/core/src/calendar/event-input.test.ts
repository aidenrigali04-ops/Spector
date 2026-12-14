import { describe, expect, it } from "vitest";
import { parseEventInput } from "./event-input";

const MATTER = "5eed0000-0000-4000-8000-0000000000a1";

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
});
