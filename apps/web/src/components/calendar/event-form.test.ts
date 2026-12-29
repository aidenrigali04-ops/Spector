import { describe, expect, it } from "vitest";
import { copyOf, formOf, inputOf, newEvent, returnDay, slotOf, takenBack, WHEN_FIELDS, withStart, withWords, type EditorEvent } from "./event-form";

/*
 * The event editor's fields (M2, Slice 2): an event read into dates and clock times in its own zone, and back;
 * a start that moves keeps the event's length; and the new-event page's address read into a first draft.
 */

const NY = "America/New_York";
const CHICAGO = "America/Chicago";

const timed: EditorEvent = {
  id: "e1",
  kind: "meeting",
  title: "Strategy call",
  allDay: false,
  startsAt: "2026-12-16T19:00:00.000Z",
  endsAt: "2026-12-16T20:30:00.000Z",
  startDate: null,
  endDate: null,
  timeZone: NY,
  location: null,
  videoUrl: null,
  description: null,
  court: null,
  judge: null,
  courtroom: null,
  deponent: null,
  courtReporter: null,
  visibility: "default",
  client: { id: "c1", name: "Harbor Lane LLC" },
  matter: { id: "m1", name: "Harbor Lane lease" },
  organizer: { id: "u1", name: "Dana Okafor" },
  deadline: null,
  guests: [],
  myResponse: null,
  declineInvites: null,
  declineNote: null,
  canEdit: true,
  seriesId: null,
  occurrence: null,
  repeat: null,
  firstOccurrence: false,
};

const allDay: EditorEvent = { ...timed, allDay: true, startsAt: null, endsAt: null, startDate: "2026-12-16", endDate: "2026-12-19" };

describe("formOf", () => {
  it("reads a timed event as dates and clock times in its own zone", () => {
    const f = formOf(timed);
    expect([f.startDay, f.startTime, f.endDay, f.endTime]).toEqual(["2026-12-16", "14:00", "2026-12-16", "15:30"]);
    expect(f.matter).toEqual({ id: "m1", name: "Harbor Lane lease", clientName: "Harbor Lane LLC" });
    expect(f.client).toBeNull();
  });

  it("shows an all-day event's last day, not the day after it", () => {
    const f = formOf(allDay);
    expect([f.startDay, f.endDay]).toEqual(["2026-12-16", "2026-12-18"]);
  });

  it("keeps a client with no matter as the event's link", () => {
    expect(formOf({ ...timed, matter: null }).client).toEqual({ id: "c1", name: "Harbor Lane LLC" });
  });

  it("reads how a series repeats, and nothing for a single event", () => {
    expect(formOf({ ...timed, seriesId: "e1", occurrence: "2026-12-16T19:00:00.000Z", repeat: "FREQ=WEEKLY;BYDAY=WE" }).recurrence).toBe("FREQ=WEEKLY;BYDAY=WE");
    expect(formOf(timed).recurrence).toBe("");
  });
});

describe("inputOf", () => {
  it("gives back the same moments", () => {
    const input = inputOf(formOf(timed));
    expect([input.startsAt, input.endsAt]).toEqual([timed.startsAt, timed.endsAt]);
    expect(input.matterId).toBe("m1");
    expect(input.clientId).toBeNull();
  });

  it("reads the clock times in the zone chosen, so a new zone moves the moment", () => {
    const input = inputOf({ ...formOf(timed), timeZone: CHICAGO });
    expect(input.startsAt).toBe("2026-12-16T20:00:00.000Z");
  });

  it("ends an all-day event on the day after its last", () => {
    expect([inputOf(formOf(allDay)).startDate, inputOf(formOf(allDay)).endDate]).toEqual(["2026-12-16", "2026-12-19"]);
  });

  it("leaves a time out when its date or clock is blank", () => {
    expect(inputOf({ ...formOf(timed), startTime: "" }).startsAt).toBeNull();
  });
});

describe("withStart", () => {
  it("keeps the length when the start moves", () => {
    const f = withStart(formOf(timed), "2026-12-17", "09:00");
    expect([f.startDay, f.startTime, f.endDay, f.endTime]).toEqual(["2026-12-17", "09:00", "2026-12-17", "10:30"]);
  });

  it("carries the end past midnight", () => {
    const f = withStart(formOf(timed), "2026-12-16", "23:30");
    expect([f.endDay, f.endTime]).toEqual(["2026-12-17", "01:00"]);
  });

  it("moves an all-day event's last day with its first", () => {
    const f = withStart(formOf(allDay), "2026-12-20", "");
    expect([f.startDay, f.endDay]).toEqual(["2026-12-20", "2026-12-22"]);
  });

  it("moves the repeat with the start: Weekly on Wednesday becomes Thursday, the third Wednesday the third Thursday", () => {
    const weekly = withStart({ ...formOf(timed), recurrence: "FREQ=WEEKLY;BYDAY=WE;COUNT=6" }, "2026-12-17", "14:00");
    expect(weekly.recurrence).toBe("FREQ=WEEKLY;BYDAY=TH;COUNT=6");
    const monthly = withStart({ ...formOf(timed), recurrence: "FREQ=MONTHLY;BYDAY=3WE" }, "2026-12-17", "14:00");
    expect(monthly.recurrence).toBe("FREQ=MONTHLY;BYDAY=3TH");
    // A rule that leaves its day to the start, or a cleared date, is left as it is.
    expect(withStart({ ...formOf(timed), recurrence: "FREQ=WEEKLY" }, "2026-12-17", "14:00").recurrence).toBe("FREQ=WEEKLY");
    expect(withStart({ ...formOf(timed), recurrence: "FREQ=WEEKLY;BYDAY=WE" }, "", "14:00").recurrence).toBe("FREQ=WEEKLY;BYDAY=WE");
  });

  it("keeps the length through a blank start, as when the hour is cleared and retyped", () => {
    const cleared = withStart(formOf(timed), formOf(timed).startDay, "");
    expect(cleared.startTime).toBe("");
    const f = withStart(cleared, cleared.startDay, "16:00");
    expect([f.startTime, f.endTime]).toEqual(["16:00", "17:30"]);
  });

  it("keeps an all-day event's days through a blank first day", () => {
    const cleared = withStart(formOf(allDay), "", "");
    const f = withStart(cleared, "2026-12-20", "");
    expect([f.startDay, f.endDay]).toEqual(["2026-12-20", "2026-12-22"]);
  });
});

describe("newEvent", () => {
  const now = new Date("2026-12-16T19:10:00.000Z");
  const organizer = { id: "u1", name: "Dana Okafor" };

  it("takes what quick create had", () => {
    const e = newEvent(
      { kind: "deadline", allDay: "false", title: "File the answer", start: "2026-12-16T19:00:00.000Z", end: "2026-12-16T20:00:00.000Z", location: "Room 4" },
      now,
      NY,
      organizer,
    );
    expect(e).toMatchObject({ id: null, kind: "deadline", title: "File the answer", allDay: false, location: "Room 4", timeZone: NY, canEdit: true });
    expect([e.startsAt, e.endsAt]).toEqual(["2026-12-16T19:00:00.000Z", "2026-12-16T20:00:00.000Z"]);
  });

  it("starts at the next half hour for an hour when nothing is given", () => {
    const e = newEvent({}, now, NY, organizer);
    expect(e).toMatchObject({ kind: "meeting", title: "", allDay: false });
    expect([e.startsAt, e.endsAt]).toEqual(["2026-12-16T19:30:00.000Z", "2026-12-16T20:30:00.000Z"]);
  });

  it("reads an all-day draft's dates", () => {
    const e = newEvent({ allDay: "true", start: "2026-12-18", end: "2026-12-19" }, now, NY, organizer);
    expect([e.allDay, e.startDate, e.endDate]).toEqual([true, "2026-12-18", "2026-12-19"]);
  });

  it("starts with the guests the address names, from the firm, once each, never the organizer", () => {
    const members = [organizer, { id: "u2", name: "Priya Shah" }, { id: "u3", name: "Sam Reyes" }];
    const e = newEvent({ guest: ["u3", "u2", "u3", "u1", "gone"] }, now, NY, organizer, members);
    expect(e.guests).toEqual([
      { id: "u3", name: "Sam Reyes", response: "needs_action", note: null },
      { id: "u2", name: "Priya Shah", response: "needs_action", note: null },
    ]);
    expect(newEvent({ guest: "u2" }, now, NY, organizer, members).guests.map((g) => g.id)).toEqual(["u2"]);
  });

  it("ignores an unknown kind and an end before the start", () => {
    const e = newEvent({ kind: "party", start: "2026-12-16T19:00:00.000Z", end: "2026-12-16T18:00:00.000Z" }, now, NY, organizer);
    expect(e.kind).toBe("meeting");
    expect(e.startsAt).toBe("2026-12-16T19:30:00.000Z");
  });
});

describe("returnDay", () => {
  it("is the start's day on the firm's clocks", () => {
    expect(returnDay({ allDay: false, startsAt: "2026-12-17T03:00:00.000Z", startDate: null }, NY)).toBe("2026-12-16");
    expect(returnDay({ allDay: true, startsAt: null, startDate: "2026-12-18" }, NY)).toBe("2026-12-18");
  });
});

describe("copyOf", () => {
  const DEV = { id: "u3", name: "Dev Patel" };
  const original = {
    ...timed,
    id: "e1",
    organizer: { id: "u2", name: "Sam Reyes" },
    guests: [
      { id: "u1", name: "Dana Okafor", response: "yes" as const, note: "On my way" },
      { id: "u3", name: "Dev Patel", response: "no" as const, note: null },
    ],
    myResponse: "yes" as const,
    canEdit: false,
    seriesId: "e1",
    occurrence: "2026-12-16T19:00:00.000Z",
    repeat: "FREQ=WEEKLY;BYDAY=WE",
    firstOccurrence: true,
    singleChanges: { before: false, after: true },
  };

  it("copies every field and the rule onto the person's own calendar, its guests asked afresh, its organizer one of them", () => {
    const copy = copyOf({ ...original, id: "e1" }, { id: "u1", name: "Dana Okafor" })!;
    expect(copy).toMatchObject({ id: null, title: "Strategy call", startsAt: original.startsAt, matter: original.matter, repeat: "FREQ=WEEKLY;BYDAY=WE" });
    expect(copy).toMatchObject({ organizer: { id: "u1" }, canEdit: true, seriesId: null, occurrence: null, myResponse: null, firstOccurrence: false });
    expect(copy.guests).toEqual([
      { id: "u2", name: "Sam Reyes", response: "needs_action", note: null },
      { ...DEV, response: "needs_action", note: null },
    ]);
    expect("singleChanges" in copy).toBe(false);
  });

  it("doesn't copy a deadline", () => {
    expect(copyOf({ ...original, id: "e1", kind: "deadline" }, DEV)).toBeNull();
  });
});

describe("an event read from words", () => {
  const f = formOf(timed);
  const sam = { id: "7f309c62-4d5e-4f70-8182-93a4b5c6d7e8", name: "Sam Reyes" };
  const read = { kind: "meeting" as const, title: "Prep", when: { day: "2026-12-17", start: 600, end: 660, minutes: null }, location: "Room 2", description: "Bring the exhibits", matter: null, matters: [], guests: [sam], notes: [] };
  const to = { allDay: false as const, day: "2026-12-17", start: 600, end: 660 };

  it("starts from where the form has the event, and from nowhere while its start isn't whole", () => {
    expect(slotOf({ ...f, startDay: "2026-12-16", startTime: "14:00", endDay: "2026-12-16", endTime: "15:30", allDay: false })).toEqual({ allDay: false, day: "2026-12-16", start: 840, end: 930 });
    expect(slotOf({ ...f, startDay: "2026-12-16", allDay: true })).toEqual({ allDay: true, day: "2026-12-16" });
    // Past midnight, the grid has it to the end of its first day.
    expect(slotOf({ ...f, allDay: false, startDay: "2026-12-16", startTime: "22:00", endDay: "2026-12-17", endTime: "01:00" })).toMatchObject({ start: 1320, end: 1440 });
    expect(slotOf({ ...f, allDay: false, startTime: "" })).toBeNull();
    expect(slotOf({ ...f, startDay: "" })).toBeNull();
  });

  it("goes in the form's own fields, and ends at midnight on the next day", () => {
    expect(withWords(f, read, to)).toMatchObject({ title: "Prep", startDay: "2026-12-17", startTime: "10:00", endDay: "2026-12-17", endTime: "11:00", location: "Room 2" });
    expect(withWords(f, read, { ...to, start: 1380, end: 1440 })).toMatchObject({ startTime: "23:00", endDay: "2026-12-18", endTime: "00:00" });
    expect(withWords({ ...f, location: "Main office", description: "Parking at the back" }, read, to)).toMatchObject({ location: "Main office", description: "Parking at the back; Bring the exhibits" });
  });

  it("leaves the time alone when the words have none", () => {
    const { startDay, startTime, endDay, endTime } = f;
    expect(withWords(f, { ...read, when: { day: null, start: null, end: null, minutes: null } }, { allDay: false, day: startDay, start: 0, end: 60 })).toMatchObject({ startDay, startTime, endDay, endTime });
  });

  it("moves an event of several days whole when the words give a day and no hours", () => {
    const days = { ...f, allDay: true, startDay: "2026-12-16", endDay: "2026-12-18" };
    const when = { day: "2027-01-04", start: null, end: null, minutes: null };
    expect(withWords(days, { ...read, when }, { allDay: true, day: "2027-01-04" })).toMatchObject({ allDay: true, startDay: "2027-01-04", endDay: "2027-01-06" });
    const night = { ...f, allDay: false, startDay: "2026-12-16", startTime: "22:00", endDay: "2026-12-17", endTime: "01:00" };
    expect(withWords(night, { ...read, when }, { allDay: false, day: "2027-01-04", start: 1320, end: 1440 })).toMatchObject({ startDay: "2027-01-04", startTime: "22:00", endDay: "2027-01-05", endTime: "01:00" });
  });

  it("is taken back without what was changed since: the time as one, the guests one by one", () => {
    const filled = withWords(f, read, to);
    expect(takenBack(filled, filled, f, WHEN_FIELDS)).toEqual(f);
    const priya = { id: "6e2f8b51-3c4d-4e6f-9071-8293a4b5c6d7", name: "Priya Shah", response: "needs_action" as const, note: null };
    const changed = takenBack({ ...filled, endTime: "11:30", guests: [...filled.guests, priya] }, filled, f, WHEN_FIELDS);
    expect(changed).toMatchObject({ title: f.title, startDay: "2026-12-17", startTime: "10:00", endTime: "11:30", location: f.location });
    expect(changed.guests).toEqual([...f.guests, priya]);
  });
});
