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

const exported = (calendar: string) => GET(new Request(`http://localhost/api/calendar/export?calendar=${encodeURIComponent(calendar)}`));

describe("importing a calendar file", () => {
  it("puts its events on the person's calendar, with a series' deleted and moved dates, and names what it left out", async () => {
    who = dana;
    await expect(actions.importEvents({ text: FILE, matterId: null })).resolves.toEqual({ ok: true, imported: 3, already: 0, notes: [OLD_SERIES] });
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
    await expect(actions.importEvents({ text: FILE, matterId: null })).resolves.toEqual({ ok: true, imported: 0, already: 3, notes: [OLD_SERIES] });
    expect(await q("select id from public.events where organizer_id = $1 and ics_uid is not null and series_id is null", [dana])).toHaveLength(3);
    expect(
      await q("select n.id from public.notifications n join public.events e on e.id = n.event_id where e.ics_uid is not null or e.series_id in (select id from public.events where ics_uid is not null)"),
    ).toEqual([]);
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
