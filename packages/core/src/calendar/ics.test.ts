import { describe, expect, it } from "vitest";
import { icsZone, parseIcs, toIcs, type IcsEvent } from "./ics";

const NY = "America/New_York";
const file = (...events: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Example//EN", ...events, "END:VCALENDAR"].join("\r\n");
const vevent = (...props: string[]) => ["BEGIN:VEVENT", ...props, "END:VEVENT"].join("\r\n");

describe("reading an .ics file", () => {
  it("reads a timed event on its zone's clock, an all-day one by its dates, and a UTC one as given", () => {
    const { events, notes } = parseIcs(
      file(
        vevent("UID:a@example.com", "SUMMARY:Status call\\, Bellhaven", "DTSTART;TZID=America/Chicago:20261216T090000", "DTEND;TZID=America/Chicago:20261216T093000", "LOCATION:Room 4", "DESCRIPTION:Line one\\nLine two"),
        vevent("UID:b@example.com", "SUMMARY:Office closed", "DTSTART;VALUE=DATE:20261224", "DTEND;VALUE=DATE:20261226"),
        vevent("UID:c@example.com", "SUMMARY:Filing window", "DTSTART:20261217T150000Z", "DURATION:PT1H30M"),
      ),
      NY,
    );
    expect(notes).toEqual([]);
    expect(events[0]).toMatchObject({
      uid: "a@example.com",
      title: "Status call, Bellhaven",
      allDay: false,
      startsAt: "2026-12-16T15:00:00.000Z",
      endsAt: "2026-12-16T15:30:00.000Z",
      timeZone: "America/Chicago",
      location: "Room 4",
      description: "Line one\nLine two",
      recurrence: null,
    });
    expect(events[1]).toMatchObject({ allDay: true, startDate: "2026-12-24", endDate: "2026-12-26", startsAt: null });
    expect(events[2]).toMatchObject({ startsAt: "2026-12-17T15:00:00.000Z", endsAt: "2026-12-17T16:30:00.000Z", timeZone: NY });
  });

  it("reads folded lines, a floating time on the fallback zone, and an Outlook zone name", () => {
    const { events } = parseIcs(
      file(
        vevent("UID:d", "SUMMARY:A very long title that an exporter has folded onto", " a second line", "DTSTART:20261216T100000", "DTEND:20261216T110000"),
        vevent("UID:e", "SUMMARY:Outlook", 'DTSTART;TZID="Pacific Standard Time":20261216T090000', 'DTEND;TZID="Pacific Standard Time":20261216T100000'),
      ),
      NY,
    );
    expect(events[0]).toMatchObject({ title: "A very long title that an exporter has folded ontoa second line", startsAt: "2026-12-16T15:00:00.000Z" });
    expect(events[1]).toMatchObject({ timeZone: "America/Los_Angeles", startsAt: "2026-12-16T17:00:00.000Z" });
  });

  it("reads a series' rule, its deleted dates, and a changed occurrence by its RECURRENCE-ID", () => {
    const { events, notes } = parseIcs(
      file(
        vevent(
          "UID:s@example.com",
          "SUMMARY:Week in review",
          "DTSTART;TZID=America/New_York:20261204T160000",
          "DTEND;TZID=America/New_York:20261204T163000",
          "RRULE:FREQ=WEEKLY;BYDAY=FR;UNTIL=20270130T045959Z;WKST=SU",
          "EXDATE;TZID=America/New_York:20261218T160000,20261225T160000",
        ),
        vevent("UID:s@example.com", "RECURRENCE-ID;TZID=America/New_York:20261211T160000", "SUMMARY:Week in review (moved)", "DTSTART;TZID=America/New_York:20261211T170000", "DTEND;TZID=America/New_York:20261211T173000"),
      ),
      NY,
    );
    expect(notes).toEqual([]);
    expect(events[0]).toMatchObject({ recurrence: "FREQ=WEEKLY;BYDAY=FR;UNTIL=20270129", exdates: ["2026-12-18T21:00:00.000Z", "2026-12-25T21:00:00.000Z"], recurrenceId: null });
    expect(events[1]).toMatchObject({ recurrenceId: "2026-12-11T21:00:00.000Z", startsAt: "2026-12-11T22:00:00.000Z", recurrence: null });
  });

  it("says what it leaves out: cancelled, no start, a rule Spector can't repeat; and leaves alarms out of the event", () => {
    const { events, notes } = parseIcs(
      file(
        vevent("UID:x", "SUMMARY:Dropped", "STATUS:CANCELLED", "DTSTART:20261216T150000Z"),
        vevent("UID:y", "SUMMARY:No time"),
        vevent("UID:z", "SUMMARY:Odd rule", "DTSTART:20261216T150000Z", "RRULE:FREQ=MONTHLY;BYSETPOS=-1;BYDAY=MO,TU,WE,TH,FR", "BEGIN:VALARM", "SUMMARY:Alarm", "TRIGGER:-PT15M", "END:VALARM"),
      ),
      NY,
    );
    expect(notes).toEqual([
      "Dropped: cancelled, so not imported.",
      "No time: no start time Spector can read, so not imported.",
      "Odd rule: repeats in a way Spector can't, so only its first time is imported.",
    ]);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ title: "Odd rule", recurrence: null, endsAt: "2026-12-16T15:15:00.000Z" });
  });

  it("refuses what isn't a calendar file", () => {
    expect(parseIcs("hello", NY)).toEqual({ events: [], notes: ["This isn't a calendar file (.ics)."] });
  });

  it("knows IANA and Windows zone names, and nothing else", () => {
    expect(icsZone("Europe/London")).toBe("Europe/London");
    expect(icsZone("Eastern Standard Time")).toBe(NY);
    expect(icsZone("/America/Chicago")).toBe("America/Chicago");
    expect(icsZone("Mars Standard Time")).toBeNull();
    expect(icsZone(undefined)).toBeNull();
  });
});

describe("writing an .ics file", () => {
  const series: IcsEvent = {
    uid: "e1@spector",
    title: "Week in review; Bellhaven, all hands",
    description: "Agenda:\nsettlement",
    location: null,
    allDay: false,
    startsAt: "2026-12-04T21:00:00.000Z",
    endsAt: "2026-12-04T21:30:00.000Z",
    startDate: null,
    endDate: null,
    timeZone: NY,
    recurrence: "FREQ=WEEKLY;BYDAY=FR",
    exdates: ["2026-12-18T21:00:00.000Z"],
    recurrenceId: null,
    private: true,
  };

  it("writes wall times with their zone, the rule, deleted dates and escapes, and reads back the same", () => {
    const text = toIcs([series, { ...series, uid: "e2@spector", allDay: true, startsAt: null, endsAt: null, startDate: "2026-12-24", endDate: "2026-12-25", recurrence: null, exdates: [], private: false }], {
      name: "Dana Okafor",
      now: "2026-12-21T12:00:00.000Z",
    });
    expect(text).toContain("DTSTART;TZID=America/New_York:20261204T160000\r\n");
    expect(text).toContain("EXDATE;TZID=America/New_York:20261218T160000\r\n");
    expect(text).toContain("SUMMARY:Week in review\\; Bellhaven\\, all hands\r\n");
    expect(text).toContain("DTSTART;VALUE=DATE:20261224\r\n");
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    const back = parseIcs(text, "UTC").events;
    expect(back[0]).toEqual(series);
    expect(back[1]).toMatchObject({ allDay: true, startDate: "2026-12-24", endDate: "2026-12-25" });
  });

  it("writes a moment in UTC as one, with no zone for a calendar to know", () => {
    const text = toIcs([{ ...series, timeZone: "UTC", startsAt: "2026-12-29T15:00:00.000Z", endsAt: "2026-12-29T15:30:00.000Z", recurrence: null, exdates: [] }], { name: "x", now: "2026-12-21T12:00:00.000Z" });
    expect(text).toContain("DTSTART:20261229T150000Z\r\nDTEND:20261229T153000Z");
    expect(text).not.toContain("TZID");
  });

  it("folds long lines at 75 octets without cutting a character", () => {
    const text = toIcs([{ ...series, recurrence: null, exdates: [], description: "é".repeat(100) }], { name: "x", now: "2026-12-21T12:00:00.000Z" });
    for (const line of text.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(parseIcs(text, NY).events[0]!.description).toBe("é".repeat(100));
  });
});
