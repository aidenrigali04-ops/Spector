import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseIcs } from "@spector/core";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * M2 Calendar, slice 5d: a calendar file (.ics) imported onto the person's calendar and exported again, against a
 * local Postgres with the seeded firm (Marrow & Lisle LLP). Dana owns the firm; Priya, a paralegal, is walled off the
 * Ridgeway acquisition. Every event in the file is invented.
 */

vi.setConfig({ testTimeout: 20_000 });

let db: SpectorDb | null = null;
const { dana, priya } = SEED.people;
const NAMES: Record<string, string> = { [dana]: "Dana Okafor", [priya]: "Priya Natarajan" };
let who: string = dana;

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({
    id: who,
    name: NAMES[who],
    role: who === dana ? "owner" : "paralegal",
    firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" },
  }),
}));
vi.mock("@/server/crm/route-guard", () => ({ PRIVATE: { "Cache-Control": "private, no-store" }, refuseVisitor: async () => null }));

const actions = await import("./actions");
const { eventForEdit } = await import("@/server/calendar/event");
const { GET } = await import("@/app/api/calendar/export/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);

/** Another calendar's export: a one-off, a weekly series with a deleted date and a moved one, a private day, and a series ending before it starts. */
const FILE = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//Example//Test//EN",
  "BEGIN:VEVENT",
  "UID:single-1@example.com",
  "DTSTART:20270301T150000Z",
  "DTEND:20270301T160000Z",
  "SUMMARY:Expert call",
  "LOCATION:Room 4",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:weekly-1@example.com",
  "DTSTART;TZID=America/New_York:20270302T090000",
  "DTEND;TZID=America/New_York:20270302T093000",
  "RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=4",
  "EXDATE;TZID=America/New_York:20270309T090000",
  "SUMMARY:Team stand-up",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:weekly-1@example.com",
  "RECURRENCE-ID;TZID=America/New_York:20270316T090000",
  "DTSTART;TZID=America/New_York:20270316T110000",
  "DTEND;TZID=America/New_York:20270316T113000",
  "SUMMARY:Team stand-up (moved)",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:private-1@example.com",
  "DTSTART;VALUE=DATE:20270305",
  "DTEND;VALUE=DATE:20270306",
  "SUMMARY:Doctor",
  "CLASS:PRIVATE",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:past-rule@example.com",
  "DTSTART:20270304T150000Z",
  "DTEND:20270304T160000Z",
  "RRULE:FREQ=WEEKLY;UNTIL=20200101",
  "SUMMARY:Old series",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const STANDUP_DELETED = "2027-03-09T14:00:00.000Z";
const STANDUP_MOVED = "2027-03-16T13:00:00.000Z";
const OLD_SERIES = "Old series: ends before it starts, so not imported.";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-calendar-ics-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 60_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

const differs = (r: Awaited<ReturnType<typeof actions.importEvents>>) => {
  if (!r.ok) throw new Error(r.message);
  return r.differs;
};

const exported = (calendar: string) => GET(new Request(`http://localhost/api/calendar/export?calendar=${encodeURIComponent(calendar)}`));

describe("importing a calendar file", () => {
  it("puts its events on the person's calendar, with a series' deleted and moved dates, and names what it left out", async () => {
    who = dana;
    await expect(actions.importEvents({ text: FILE, matterId: null })).resolves.toEqual({ ok: true, imported: 3, already: 0, notes: [OLD_SERIES], differs: [] });
    const made = await q<{ id: string; title: string; visibility: string; recurrence: string | null; kind: string }>(
      "select id, title, visibility, recurrence, kind::text from public.events where organizer_id = $1 and ics_uid is not null order by title",
      [dana],
    );
    expect(made.map(({ title, visibility, recurrence, kind }) => ({ title, visibility, recurrence, kind }))).toEqual([
      { title: "Doctor", visibility: "private", recurrence: null, kind: "meeting" },
      { title: "Expert call", visibility: "default", recurrence: null, kind: "meeting" },
      { title: "Team stand-up", visibility: "default", recurrence: "FREQ=WEEKLY;BYDAY=TU;COUNT=4", kind: "meeting" },
    ]);
    const standup = made.find((e) => e.title === "Team stand-up")!.id;
    const exceptions = await q<{ occurrence: string; deleted: boolean; title: string; starts: string }>(
      `select occurrence, deleted_at is not null as deleted, title, to_char(starts_at at time zone 'UTC', 'HH24:MI') as starts
       from public.events where series_id = $1 order by occurrence`,
      [standup],
    );
    expect(exceptions).toEqual([
      { occurrence: STANDUP_DELETED, deleted: true, title: "Team stand-up", starts: "14:00" },
      { occurrence: STANDUP_MOVED, deleted: false, title: "Team stand-up (moved)", starts: "15:00" },
    ]);
  });

  it("finds what's already there when the same file comes again, and tells nobody", async () => {
    who = dana;
    await expect(actions.importEvents({ text: FILE, matterId: null })).resolves.toEqual({ ok: true, imported: 0, already: 3, notes: [OLD_SERIES], differs: [] });
    expect(await q("select id from public.events where organizer_id = $1 and ics_uid is not null and series_id is null", [dana])).toHaveLength(3);
    expect(
      await q("select n.id from public.notifications n join public.events e on e.id = n.event_id where e.ics_uid is not null or e.series_id in (select id from public.events where ics_uid is not null)"),
    ).toEqual([]);
  });

  it("names each date the file has otherwise when it comes again changed, and changes nothing", async () => {
    who = dana;
    const before = await q("select id, starts_at, start_date, deleted_at from public.events where organizer_id = $1 order by id", [dana]);
    const changed = FILE.replace("DTSTART:20270301T150000Z", "DTSTART:20270303T150000Z")
      .replace("DTEND:20270301T160000Z", "DTEND:20270303T160000Z")
      .replace("DTSTART;TZID=America/New_York:20270316T110000", "DTSTART;TZID=America/New_York:20270316T130000")
      .replace("DTEND;TZID=America/New_York:20270316T113000", "DTEND;TZID=America/New_York:20270316T133000")
      .replace("EXDATE;TZID=America/New_York:20270309T090000", "EXDATE;TZID=America/New_York:20270309T090000,20270323T090000")
      .replace("DTSTART;VALUE=DATE:20270305", "DTSTART;VALUE=DATE:20280305")
      .replace("DTEND;VALUE=DATE:20270306", "DTEND;VALUE=DATE:20280306");
    const again = await actions.importEvents({ text: changed, matterId: null });
    expect(again).toMatchObject({ ok: true, imported: 0, already: 3, notes: [OLD_SERIES] });
    // A date taken off is changed on the calendar; the others can be taken from the file.
    expect(differs(again).map((d) => d.move && { at: d.move.at, to: d.move.to })).toEqual([
      { at: undefined, to: { startsAt: "2027-03-03T15:00:00.000Z", endsAt: "2027-03-03T16:00:00.000Z" } },
      null,
      { at: undefined, to: { startDate: "2028-03-05", endDate: "2028-03-06" } },
      { at: STANDUP_MOVED, to: { startsAt: "2027-03-16T17:00:00.000Z", endsAt: "2027-03-16T17:30:00.000Z" } },
    ]);
    expect(differs(again).map(({ title, here, file }) => ({ title, here, file }))).toEqual([
        { title: "Expert call", here: "Monday, March 1 · 10 – 11 AM", file: "Wednesday, March 3 · 10 – 11 AM" },
        { title: "Team stand-up", here: "Tuesday, March 23 · 9 – 9:30 AM", file: null },
        { title: "Doctor", here: "Friday, March 5 (2027)", file: "Sunday, March 5 (2028)" },
        { title: "Team stand-up (moved)", here: "Tuesday, March 16 · 11 – 11:30 AM", file: "Tuesday, March 16 · 1 – 1:30 PM" },
    ]);
    const rule = FILE.replace("RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=4", "RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=6");
    await expect(actions.importEvents({ text: rule, matterId: null })).resolves.toMatchObject({
      differs: [{ title: "Team stand-up", here: "Tuesday, March 2 · 9 – 9:30 AM", file: "The same start, on other dates after it" }],
    });
    expect(await q("select id, starts_at, start_date, deleted_at from public.events where organizer_id = $1 order by id", [dana])).toEqual(before);
  });

  describe("a hearing the file has moved", () => {
    const hearing = (day: string) =>
      ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:hearing-1@example.com", `DTSTART:202704${day}T140000Z`, `DTEND:202704${day}T150000Z`, "SUMMARY:Motion hearing", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const matterId = SEED.matters.contractDispute;
    const deadline = async (title: string, day: string, count: number | null, owner: string = dana) =>
      (
        await q<{ id: string }>(
          `insert into public.events (workspace_id, organizer_id, created_by, kind, title, all_day, start_date, end_date, time_zone, matter_id, responsible_id, trigger_event, trigger_date, count_days)
           values ($1, $2, $2, 'deadline', $3, true, $4::date, $4::date + 1, 'America/New_York', $5, $2, 'Hearing on the motion', '2027-04-12', $6) returning id`,
          [SEED.firmId, owner, title, day, matterId, count],
        )
      )[0]!.id;
    const days = async () =>
      Object.fromEntries(
        (await q<{ title: string; day: string; trigger: string | null }>(
          `select title, to_char(coalesce(start_date, (starts_at at time zone 'America/New_York')::date), 'YYYY-MM-DD') as day, to_char(trigger_date, 'YYYY-MM-DD') as trigger
           from public.events where ics_uid = 'hearing-1@example.com' or trigger_event = 'Hearing on the motion'`,
        )).map((e) => [e.title, e.trigger ? `${e.day} from ${e.trigger}` : e.day]),
      );
    afterAll(() => q("delete from public.events where ics_uid = 'hearing-1@example.com' or trigger_event = 'Hearing on the motion'"));
    let opposition: string;
    let theirs: string;

    it("shows both dates, with the deadlines on the matter that count from the old one, and moves nothing", async () => {
      who = dana;
      await expect(actions.importEvents({ text: hearing("12"), matterId })).resolves.toMatchObject({ ok: true, imported: 1, differs: [] });
      opposition = await deadline("Opposition due", "2027-03-29", -14);
      theirs = await deadline("Exhibits due", "2027-04-05", -7, SEED.people.sam);
      const before = await days();
      const [d] = differs(await actions.importEvents({ text: hearing("20"), matterId }));
      expect(d).toMatchObject({ title: "Motion hearing", here: "Monday, April 12 · 10 – 11 AM", file: "Tuesday, April 20 · 10 – 11 AM" });
      expect(d!.deadlines).toEqual([
        { id: opposition, title: "Opposition due", from: "2027-03-29", to: "2027-04-06", rolled: false, trigger: "Hearing on the motion", canMove: true, who: null },
        { id: theirs, title: "Exhibits due", from: "2027-04-05", to: "2027-04-13", rolled: false, trigger: "Hearing on the motion", canMove: false, who: "Sam Reyes" },
      ]);
      expect(await days()).toEqual(before);
    });

    it("moves the hearing alone when no deadline is chosen, and refuses a time shown before that", async () => {
      who = dana;
      const [d] = differs(await actions.importEvents({ text: hearing("20"), matterId }));
      // Nobody but its organizer, and nothing by halves: a deadline that isn't theirs to move stops the hearing too.
      who = priya;
      await expect(actions.acceptImportedMoves([{ ...d!.move, deadlines: [] }])).resolves.toMatchObject({ ok: false });
      who = dana;
      const before = await days();
      await expect(actions.acceptImportedMoves([{ ...d!.move, deadlines: [theirs] }])).resolves.toMatchObject({ ok: false });
      expect(await days()).toEqual(before);

      await expect(actions.acceptImportedMoves([{ ...d!.move, deadlines: [] }])).resolves.toEqual({ ok: true, events: 1, deadlines: 0 });
      expect(await days()).toEqual({ ...before, "Motion hearing": "2027-04-20" });
      await expect(actions.acceptImportedMoves([{ ...d!.move, deadlines: [] }])).resolves.toEqual({
        ok: false,
        message: "Motion hearing has changed since. Import the file again to see where it is now.",
      });
      await expect(actions.importEvents({ text: hearing("20"), matterId })).resolves.toMatchObject({ already: 1, differs: [] });
    });

    it("takes a chosen deadline along, counted again from the new day", async () => {
      who = dana;
      await q("update public.events set starts_at = '2027-04-12T14:00:00Z', ends_at = '2027-04-12T15:00:00Z' where ics_uid = 'hearing-1@example.com'");
      const [d] = differs(await actions.importEvents({ text: hearing("20"), matterId }));
      await expect(actions.acceptImportedMoves([{ ...d!.move, deadlines: [opposition] }])).resolves.toEqual({ ok: true, events: 1, deadlines: 1 });
      expect(await days()).toEqual({ "Motion hearing": "2027-04-20", "Opposition due": "2027-04-06 from 2027-04-20", "Exhibits due": "2027-04-05 from 2027-04-12" });
    });

    it("moves one date of a series, and leaves the others", async () => {
      who = dana;
      const changed = FILE.replace("DTSTART;TZID=America/New_York:20270316T110000", "DTSTART;TZID=America/New_York:20270316T130000").replace(
        "DTEND;TZID=America/New_York:20270316T113000",
        "DTEND;TZID=America/New_York:20270316T133000",
      );
      const moves = differs(await actions.importEvents({ text: changed, matterId: null })).map((d) => ({ ...d.move, deadlines: [] }));
      expect(moves).toHaveLength(1);
      await expect(actions.acceptImportedMoves(moves)).resolves.toEqual({ ok: true, events: 1, deadlines: 0 });
      await expect(actions.importEvents({ text: changed, matterId: null })).resolves.toMatchObject({ already: 3, differs: [] });
    });
  });

  it("takes one date of a series without its series once, and shows where it moved to after that", async () => {
    who = dana;
    const alone = (hour: string) =>
      ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:elsewhere@example.com", "RECURRENCE-ID:20270506T140000Z", `DTSTART:20270506T${hour}0000Z`, `DTEND:20270506T${hour}3000Z`, "SUMMARY:Case call", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    await expect(actions.importEvents({ text: alone("15"), matterId: null })).resolves.toMatchObject({ imported: 1, already: 0 });
    await expect(actions.importEvents({ text: alone("15"), matterId: null })).resolves.toMatchObject({ imported: 0, already: 1, differs: [] });
    const again = await actions.importEvents({ text: alone("17"), matterId: null });
    expect(differs(again)).toMatchObject([{ title: "Case call", here: "Thursday, May 6 · 11 – 11:30 AM", file: "Thursday, May 6 · 1 – 1:30 PM" }]);
    expect(await q("delete from public.events where title = 'Case call' returning id")).toHaveLength(1);
  });

  it("puts them on a matter the person can open, and never on one they can't", async () => {
    who = dana;
    const one = FILE.replace(/UID:single-1@example.com/, "UID:single-2@example.com");
    await expect(actions.importEvents({ text: one, matterId: SEED.matters.contractDispute })).resolves.toMatchObject({ ok: true, imported: 1, already: 2 });
    expect(await q("select matter_id, client_id from public.events where ics_uid = 'single-2@example.com'")).toEqual([
      { matter_id: SEED.matters.contractDispute, client_id: SEED.clients.bellhaven },
    ]);
    who = priya;
    await expect(actions.importEvents({ text: FILE, matterId: SEED.matters.ridgewayAcquisition })).resolves.toEqual({
      ok: false,
      field: "matterId",
      message: "That matter can't be found.",
    });
    await expect(actions.importEvents({ text: "hello", matterId: null })).resolves.toEqual({ ok: false, field: "file", message: "This isn't a calendar file (.ics)." });
  });
});

describe("exporting a calendar", () => {
  it("gives the person's own calendar back as a file another calendar reads the same way", async () => {
    who = dana;
    const res = await exported("me");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("content-disposition")).toContain('filename="Dana Okafor.ics"');
    const text = await res.text();
    expect(text).toContain("EXDATE;TZID=America/New_York:20270309T090000");
    expect(text).toContain("RECURRENCE-ID;TZID=America/New_York:20270316T090000");
    const back = parseIcs(text, "America/New_York").events.filter((e) => e.uid.endsWith("@example.com"));
    expect(back.map((e) => [e.uid, e.title, e.exdates, e.recurrenceId, e.private]).sort()).toEqual(
      [
        ["private-1@example.com", "Doctor", [], null, true],
        ["single-1@example.com", "Expert call", [], null, false],
        ["single-2@example.com", "Expert call", [], null, false],
        ["weekly-1@example.com", "Team stand-up", [STANDUP_DELETED], null, false],
        ["weekly-1@example.com", "Team stand-up (moved)", [], STANDUP_MOVED, false],
      ].sort(),
    );
  });

  it("gives a matter's events to someone who can open it, and nothing of a walled one", async () => {
    who = dana;
    const matter = await (await exported(`matter:${SEED.matters.contractDispute}`)).text();
    expect(matter).toContain("UID:single-2@example.com");
    expect(matter).not.toContain("UID:single-1@example.com");
    who = priya;
    expect((await exported(`matter:${SEED.matters.ridgewayAcquisition}`)).status).toBe(404);
    expect((await exported(`member:${dana}`)).status).toBe(404);
    expect((await exported("nonsense")).status).toBe(400);
  });
});

describe("a series whose first occurrence is in the trash", () => {
  it("opens without a date on its first one that isn't", async () => {
    who = dana;
    const [standup] = await q<{ id: string }>("select id from public.events where ics_uid = 'weekly-1@example.com' and organizer_id = $1", [dana]);
    await expect(actions.deleteEvent(standup!.id, undefined, { scope: "this", at: "2027-03-02T14:00:00.000Z" })).resolves.toMatchObject({ ok: true });
    // The 2nd is in the trash, the 9th was deleted in the file, and the 16th was moved: it opens on the moved one.
    await expect(eventForEdit(standup!.id)).resolves.toMatchObject({ title: "Team stand-up (moved)", seriesId: standup!.id, occurrence: STANDUP_MOVED });
  });
});
