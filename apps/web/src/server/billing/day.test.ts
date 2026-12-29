import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Time from one's own day, against a local Postgres with the real migrations and the seeded firm, which keeps New York
 * time. Dana can open every matter, Sam can't open the lease renewal, and Priya is walled off Ridgeway. Each test has a
 * day of its own, before the clocks change on March 8: 9:00 AM is 14:00 UTC.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});
const { readDayTime, recordDayTime } = await import("@/app/(paper)/(app)/invoices/time/day-actions");
const { logMeetingTime, meetingTime } = await import("@/app/(paper)/(app)/meetings/time-actions");

const { dana, sam, priya } = SEED.people;
const { firmId } = SEED;
const { contractDispute: dispute, leaseRenewal: lease, ridgewayAcquisition: ridgeway } = SEED.matters;
const ALEX = "5eed0000-0000-4000-8000-0000000a1e01";
const CLOSED = "You can't record time from this day.";
const CHANGED = "Some of this was logged or changed since you opened it, so nothing was recorded. Check what's left.";
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const make = async (sql: string, params: unknown[]) => (await server<{ id: string }>(`${sql} returning id::text as id`, params))[0]!.id;

const meeting = (matter: string, from: string, to: string, over: { event?: string; occurrence?: string; by?: string } = {}) =>
  make(
    `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, starts_at, ends_at, time_zone, organizer_id, created_by, event_id, occurrence)
     values ($1, 'Settlement range', (select client_id from public.matters where id = $2), $2, $3, $4, 'America/New_York', $5, $5, $6, $7)`,
    [firmId, matter, from, to, over.by ?? dana, over.event ?? null, over.occurrence ?? null],
  );
const event = (matter: string, from: string, to: string, over: { kind?: string; title?: string; by?: string; rule?: string; visibility?: string } = {}) =>
  make(
    `insert into public.events (workspace_id, title, kind, client_id, matter_id, starts_at, ends_at, time_zone, organizer_id, created_by, recurrence, visibility)
     values ($1, $2, $3, (select client_id from public.matters where id = $4), $4, $5, $6, 'America/New_York', $7, $7, $8, $9)`,
    [firmId, over.title ?? "Worst case with the judge", over.kind ?? "hearing", matter, from, to, over.by ?? dana, over.rule ?? null, over.visibility ?? "default"],
  );
const guest = (id: string, who: string, response = "yes") => server("insert into public.event_guests (event_id, workspace_id, user_id, response, added_by) values ($1, $2, $3, $4, $5)", [id, firmId, who, response, dana]);
const call = (matter: string, at: string, over: { minutes?: number | null; outcome?: string; by?: string } = {}) =>
  make(
    `insert into public.activities (workspace_id, kind, client_id, matter_id, body, duration_minutes, outcome, occurred_at, created_by)
     values ($1, 'call', (select client_id from public.matters where id = $2), $2, 'They want to settle.', $3, $4, $5, $6)`,
    [firmId, matter, over.minutes === undefined ? 20 : over.minutes, over.outcome ?? "connected", at, over.by ?? dana],
  );
const saved = async (matter: string, title: string, from: string, to: string, by: string = dana, was?: string) => {
  const id = was ?? (await make("insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by) values ($1, (select client_id from public.matters where id = $2), $2, $3, $4, $4, $4)", [firmId, matter, title, by]));
  await server("insert into public.document_versions (workspace_id, document_id, title, content, author_id, started_at, saved_at) values ($1, $2, $3, '{}'::jsonb, $4, $5, $6)", [firmId, id, title, by, from, to]);
  return id;
};
const task = (matter: string, title: string, at: string, by: string = dana) =>
  make("insert into public.tasks (workspace_id, title, matter_id, assignee_id, created_by) values ($1, $2, $3, $4, $4)", [firmId, title, matter, by]).then((id) =>
    server("update public.tasks set completed_at = $2, completed_by = $3 where id = $1", [id, at, by]),
  );

const read = async (day: string) => {
  const r = await readDayTime(day);
  if (!r.ok) throw new Error(r.message);
  return r.time;
};
const found = async (day: string) => (await read(day)).things.map((t) => [t.kind, t.minutes, t.words]);
/** As the sheet sends it, from what it was shown: every suggestion, half an hour each unless it has its own. */
const record = (shown: Awaited<ReturnType<typeof read>>, over: Record<string, unknown> = {}) =>
  recordDayTime({
    me: member!.userId,
    day: shown.day,
    logged: Object.fromEntries(shown.matters.map((m) => [m.id, m.logged])),
    entries: shown.things.map((t) => ({ kind: t.kind, id: t.id, matterId: t.matterId, minutes: t.minutes ?? 30, words: t.words || "Reviewed the file" })),
    ...over,
  });
const entries = (day: string) =>
  server<{ who: string; matter: string; minutes: number; narrative: string; kind: string | null; meeting: string | null }>(
    `select timekeeper_id::text as who, matter_id::text as matter, minutes, narrative, from_kind as kind, meeting_id::text as meeting
     from public.time_entries where work_date = $1::date and workspace_id = $2 order by created_at, minutes`,
    [day, firmId],
  );

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-billing-day-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const row = async (id: string) => (await memberOf(db, id, firmId))!;
  people = { dana: await row(dana), sam: await row(sam), priya: await row(priya) };
  await server("insert into auth.users (id, email) values ($1, 'alex-day@example.com')", [ALEX]);
  await server("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'staff')", [firmId, ALEX]);
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => as("dana"));

describe("what a person did on a day", () => {
  it("is their meetings, events, calls, documents and finished tasks, by matter, with the hours only of what was measured", async () => {
    await event(dispute, "2026-02-03T14:00:00Z", "2026-02-03T15:30:00Z");
    await meeting(lease, "2026-02-03T16:00:00Z", "2026-02-03T16:20:00Z");
    await call(ridgeway, "2026-02-03T17:00:00Z", { minutes: 12 });
    await saved(dispute, "Answer and counterclaims", "2026-02-03T18:00:00Z", "2026-02-03T20:00:00Z");
    await task(dispute, "Ask whether they'd take half", "2026-02-03T21:00:00Z");
    const day = await read("2026-02-03");
    expect(day.things.map((t) => [t.matterId, t.kind, t.minutes, t.words])).toEqual([
      [dispute, "event", 90, "Attended hearing"],
      [dispute, "document", null, "Worked on Answer and counterclaims"],
      [dispute, "task", null, ""],
      [lease, "meeting", 20, "Meeting"],
      [ridgeway, "activity", 12, "Phone call"],
    ]);
    expect(day).toMatchObject({ day: "2026-02-03", timeZone: "America/New_York" });
    expect(day.matters.map((m) => [m.id, m.logged])).toEqual([[dispute, 0], [lease, 0], [ridgeway, 0]]);
    // The firm's own names for things are for the person to see, and in none of the words.
    expect(day.things.map((t) => t.title)).toEqual(expect.arrayContaining(["Worst case with the judge", "Settlement range", "Ask whether they'd take half"]));
    expect(day.things.map((t) => t.words).join(" ")).not.toMatch(/worst|settle|half/i);
  });

  it("is the firm's day, not the server's", async () => {
    // 11:30 PM on February 4 in New York, already February 5 in UTC.
    await call(dispute, "2026-02-05T04:30:00Z");
    expect(await found("2026-02-04")).toEqual([["activity", 20, "Phone call"]]);
    expect(await found("2026-02-05")).toEqual([]);
  });

  it("is the person's own, and never what they can't open", async () => {
    await call(dispute, "2026-02-06T14:00:00Z", { by: sam });
    await saved(dispute, "Sam's draft", "2026-02-06T15:00:00Z", "2026-02-06T15:30:00Z", sam);
    await task(dispute, "Sam's task", "2026-02-06T16:00:00Z", sam);
    await event(dispute, "2026-02-06T17:00:00Z", "2026-02-06T18:00:00Z", { by: sam });
    await meeting(dispute, "2026-02-06T19:00:00Z", "2026-02-06T20:00:00Z", { by: sam });
    expect(await found("2026-02-06")).toEqual([]);
    as("sam");
    expect((await found("2026-02-06")).map(([kind]) => kind)).toEqual(["activity", "document", "task", "event", "meeting"]);
    // Work on a matter that was closed to them since.
    await call(lease, "2026-02-07T14:00:00Z", { by: sam });
    await saved(lease, "Lease", "2026-02-07T15:00:00Z", "2026-02-07T15:30:00Z", sam);
    const mine = await call(dispute, "2026-02-07T16:00:00Z", { by: sam });
    expect((await read("2026-02-07")).things.map((t) => t.id)).toEqual([mine]);
  });

  it("leaves out what they turned down, weren't at, was canceled, or didn't reach anybody", async () => {
    const no = await event(dispute, "2026-02-09T14:00:00Z", "2026-02-09T15:00:00Z", { by: sam });
    await guest(no, dana, "no");
    const absent = await meeting(dispute, "2026-02-09T16:00:00Z", "2026-02-09T17:00:00Z");
    await server("insert into public.meeting_participants (session_id, workspace_id, user_id, added_by) values ($1, $2, $3, $3)", [absent, firmId, dana]);
    await server("update public.meeting_participants set attendance = 'absent' where session_id = $1", [absent]);
    const canceled = await meeting(dispute, "2026-02-09T18:00:00Z", "2026-02-09T19:00:00Z");
    await server("update public.meeting_sessions set state = 'canceled' where id = $1", [canceled]);
    await call(dispute, "2026-02-09T20:00:00Z", { outcome: "no_answer", minutes: null });
    expect(await found("2026-02-09")).toEqual([]);
    const yes = await event(dispute, "2026-02-09T21:00:00Z", "2026-02-09T21:30:00Z", { by: sam });
    await guest(yes, dana);
    expect(await found("2026-02-09")).toEqual([["event", 30, "Attended hearing"]]);
  });

  it("counts a calendar event and the meeting made from it once, each week on its own", async () => {
    const weekly = await event(dispute, "2026-01-05T14:00:00Z", "2026-01-05T14:45:00Z", { kind: "meeting", rule: "FREQ=WEEKLY;BYDAY=MO" });
    await meeting(dispute, "2026-01-12T14:00:00Z", "2026-01-12T14:50:00Z", { event: weekly, occurrence: "2026-01-12T14:00:00.000Z" });
    expect(await found("2026-01-05")).toEqual([["event", 45, "Meeting"]]);
    expect(await found("2026-01-12")).toEqual([["meeting", 50, "Meeting"]]);
    expect(await found("2026-01-13")).toEqual([]);
    // This week's is logged, and next week's is still theirs to log.
    expect(await record(await read("2026-01-05"))).toEqual({ ok: true });
    expect(await found("2026-01-05")).toEqual([]);
    expect(await found("2026-01-19")).toEqual([["event", 45, "Meeting"]]);
    await server("delete from public.events where id = $1", [weekly]);
  });

  it("names nobody in the words for a private event, or for a meeting made from one", async () => {
    const event1 = await event(dispute, "2026-02-19T14:00:00Z", "2026-02-19T15:00:00Z", { kind: "deposition", title: "Quinlan deposition" });
    await server("update public.events set deponent = 'Mara Quinlan' where id = $1", [event1]);
    const event2 = await event(dispute, "2026-02-19T16:00:00Z", "2026-02-19T17:00:00Z", { kind: "meeting" });
    await guest(event2, sam);
    const event3 = await event(dispute, "2026-02-19T18:00:00Z", "2026-02-19T19:00:00Z", { kind: "meeting" });
    const met = await meeting(dispute, "2026-02-19T18:00:00Z", "2026-02-19T19:00:00Z", { event: event3 });
    await server("insert into public.meeting_participants (session_id, workspace_id, guest_name, added_by) values ($1, $2, 'Mara Quinlan', $3)", [met, firmId, dana]);
    const words = async () => (await read("2026-02-19")).things.map((t) => t.words);
    expect(await words()).toEqual(["Attended deposition of Mara Quinlan", "Meeting with Sam Reyes", "Meeting with Mara Quinlan"]);
    await server("update public.events set visibility = 'private' where id = any($1::uuid[])", [[event1, event2, event3]]);
    expect(await words()).toEqual(["Attended deposition", "Meeting", "Meeting"]);
    // The person still sees which it was.
    expect((await read("2026-02-19")).things[0]!.title).toBe("Quinlan deposition");
  });

  it("starts two things at once with no hours", async () => {
    await event(dispute, "2026-02-10T14:00:00Z", "2026-02-10T15:00:00Z");
    await meeting(lease, "2026-02-10T14:30:00Z", "2026-02-10T15:30:00Z");
    expect((await read("2026-02-10")).things.map((t) => [t.minutes, t.sameTime?.matterId])).toEqual([[null, lease], [null, dispute]]);
  });

  it("is refused for a day to come, for nonsense, and for staff", async () => {
    for (const day of ["2999-01-01", "2026-02-30", "today", ""]) expect(await readDayTime(day)).toEqual({ ok: false, message: CLOSED });
    member = await memberOf(db, ALEX, firmId);
    expect(await readDayTime("2026-02-03")).toEqual({ ok: false, message: CLOSED });
  });
});

describe("recording it", () => {
  it("saves each as their own entry that says what it was from, and suggests it no more", async () => {
    const met = await meeting(dispute, "2026-02-11T14:00:00Z", "2026-02-11T15:00:00Z");
    const doc = await saved(dispute, "Answer", "2026-02-11T16:00:00Z", "2026-02-11T17:00:00Z");
    expect(await record(await read("2026-02-11"))).toEqual({ ok: true });
    expect(await entries("2026-02-11")).toEqual([
      { who: dana, matter: dispute, minutes: 30, narrative: "Worked on Answer", kind: "document", meeting: null },
      { who: dana, matter: dispute, minutes: 60, narrative: "Meeting", kind: "meeting", meeting: met },
    ]);
    expect(await read("2026-02-11")).toMatchObject({ things: [], matters: [] });
    // The meeting's own page knows it's logged. The document, worked on again the day after, is other work.
    expect(await meetingTime(met)).toMatchObject({ ok: true, time: { logged: 90 } });
    await saved(dispute, "Answer", "2026-02-12T16:00:00Z", "2026-02-12T17:00:00Z", dana, doc);
    expect((await read("2026-02-12")).things.map((t) => t.id)).toEqual([doc]);
    // Deleted, it can be logged again.
    await server("delete from public.time_entries where from_id = $1", [met]);
    expect((await read("2026-02-11")).things.map((t) => t.id)).toEqual([met]);
  });

  it("leaves out a meeting that was logged from its own page, and one whose entry was moved to another day", async () => {
    const met = await meeting(dispute, "2026-02-13T14:00:00Z", "2026-02-13T15:00:00Z");
    const shown = await meetingTime(met);
    if (!shown.ok) throw new Error(shown.message);
    expect(await logMeetingTime(met, { from: dana, matter: dispute, day: "2026-02-13", logged: 0, minutes: 45, narrative: "Meeting", billable: "billable" })).toEqual({ ok: true });
    expect(await found("2026-02-13")).toEqual([]);
    await server("update public.time_entries set work_date = '2026-02-14' where meeting_id = $1", [met]);
    expect(await found("2026-02-13")).toEqual([]);
  });

  it("is once when two tabs record the same day: the second is told, and shown what's left", async () => {
    await call(dispute, "2026-02-16T14:00:00Z");
    const shown = await read("2026-02-16");
    const both = await Promise.all([record(shown), record(shown)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(both.find((r) => !r.ok)).toMatchObject({ message: CHANGED, time: { things: [] } });
    expect(await entries("2026-02-16")).toHaveLength(1);
  });

  it("is all or none: nothing is saved when one of them changed", async () => {
    await call(dispute, "2026-02-17T14:00:00Z");
    const moved = await call(dispute, "2026-02-17T15:00:00Z");
    const shown = await read("2026-02-17");
    await server("update public.activities set matter_id = $2, client_id = (select client_id from public.matters where id = $2) where id = $1", [moved, lease]);
    const r = await record(shown);
    expect(r).toMatchObject({ ok: false, message: CHANGED });
    expect(r.ok ? [] : r.time?.things.map((t) => t.matterId)).toEqual([dispute, lease]);
    expect(await entries("2026-02-17")).toEqual([]);
    // Time added beside it by hand says so too, before an hour is billed twice.
    const again = await read("2026-02-17");
    await db.asMember(dana, (q) => q.query("select public.time_entry_save(null, null, $1::jsonb)", [JSON.stringify({ matter_id: dispute, work_date: "2026-02-17", minutes: 20, narrative: "Phone call" })]));
    expect(await record(again)).toMatchObject({ ok: false, message: CHANGED, time: { matters: [{ id: dispute, logged: 20 }, { id: lease, logged: 0 }] } });
    expect(await entries("2026-02-17")).toHaveLength(1);
  });

  it("takes nothing that wasn't theirs to record, and no made-up thing", async () => {
    const theirs = await call(dispute, "2026-02-18T14:00:00Z", { by: sam });
    await call(dispute, "2026-02-18T15:00:00Z");
    const shown = await read("2026-02-18");
    const one = { kind: "activity", id: theirs, matterId: dispute, minutes: 20, words: "Phone call" };
    expect(await record(shown, { entries: [one] })).toMatchObject({ ok: false, message: CHANGED });
    expect(await record(shown, { me: sam })).toMatchObject({ ok: false, message: expect.stringContaining("signed in as someone else") });
    for (const bad of [{ ...one, minutes: 0 }, { ...one, minutes: 1_441 }, { ...one, words: " " }, { ...one, kind: "note" }, { ...one, rate_cents: 1 }])
      expect(await record(shown, { entries: [bad] })).toEqual({ ok: false, message: "Check the hours and what you did." });
    expect(await entries("2026-02-18")).toEqual([]);
  });
});
