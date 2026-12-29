import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * One's own time on a meeting, against a local Postgres with the real migrations and the seeded firm, which keeps New
 * York time. Dana ran the meetings; Priya is walled off Ridgeway; Alex can be made staff, or somebody who only views.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});
const { recordsTime } = await import("./time");
const { logMeetingTime, meetingTime } = await import("@/app/(paper)/(app)/meetings/time-actions");

const { dana, sam, priya } = SEED.people;
const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
const ALEX = "5eed0000-0000-4000-8000-0000000a1e00";
const NONE = { ok: false, message: "You can't log time on this meeting." };
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
/** A meeting on a matter, an hour long unless said. Each test has a day of its own, so none counts another's time. */
const meeting = async (matter: string | null, startsAt: string, endsAt: string) =>
  (
    await server<{ id: string }>(
      `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, starts_at, ends_at, time_zone, organizer_id, created_by)
       values ($1, 'Settlement range with the carrier', (select client_id from public.matters where id = $2), $2, $3, $4, 'America/Los_Angeles', $5, $5) returning id`,
      [SEED.firmId, matter, startsAt, endsAt, dana],
    )
  )[0]!.id;
const time = async (id: string) => {
  const r = await meetingTime(id);
  if (!r.ok) throw new Error(r.message);
  return r.time;
};
/** As the dialog sends it, with what it showed. */
const log = async (id: string, over: Record<string, unknown> = {}) => {
  const shown = await meetingTime(id);
  const { matter, day, logged } = shown.ok ? shown.time : { matter: { id: randomUUID() }, day: "2026-03-01", logged: 0 };
  return logMeetingTime(id, { from: member!.userId, matter: matter.id, day, logged, minutes: 45, narrative: "Phone call with Mara Quinlan", billable: "billable", ...over });
};
const entries = (day: string) =>
  server<{ who: string; matter: string; minutes: number; narrative: string; billable: string }>(
    "select timekeeper_id as who, matter_id as matter, minutes, narrative, billable::text as billable from public.time_entries where work_date = $1::date and workspace_id = $2 order by created_at",
    [day, SEED.firmId],
  );

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-meetings-time-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const row = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await row(dana), sam: await row(sam), priya: await row(priya) };
  await server("insert into auth.users (id, email) values ($1, 'alex@example.com')", [ALEX]);
  await server("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'staff')", [SEED.firmId, ALEX]);
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => as("dana"));

describe("logging one's time on a meeting", () => {
  it("is their own entry on its matter, on the day it was on the firm's clock", async () => {
    // 11:30 PM on March 3 in New York, already March 4 in UTC.
    const id = await meeting(contractDispute, "2026-03-04T04:30:00Z", "2026-03-04T05:15:00Z");
    as("sam");
    expect(await time(id)).toMatchObject({ matter: { id: contractDispute }, day: "2026-03-03", minutes: 45, words: "Meeting", logged: 0, closed: null });
    expect(await log(id)).toEqual({ ok: true });
    expect(await entries("2026-03-03")).toEqual([{ who: sam, matter: contractDispute, minutes: 45, narrative: "Phone call with Mara Quinlan", billable: "billable" }]);
    expect(await entries("2026-03-04")).toEqual([]);
    // Dana has logged none of her own, and Sam is told what's there.
    expect((await time(id)).logged).toBe(45);
    as("dana");
    expect((await time(id)).logged).toBe(0);
  });

  it("isn't saved twice when a first try had gone through: they see it, and then may log more", async () => {
    const id = await meeting(contractDispute, "2026-03-10T15:00:00Z", "2026-03-10T16:00:00Z");
    expect(await log(id)).toEqual({ ok: true });
    const again = await log(id, { logged: 0 });
    expect(again).toMatchObject({ ok: false, time: { logged: 45, day: "2026-03-10" } });
    expect(await entries("2026-03-10")).toHaveLength(1);
    expect(await log(id, { logged: 45, minutes: 30, billable: "no_charge" })).toEqual({ ok: true });
    expect((await entries("2026-03-10")).map((e) => [e.minutes, e.billable])).toEqual([[45, "billable"], [30, "no_charge"]]);
  });

  it("is saved once when two tries overlap", async () => {
    const id = await meeting(contractDispute, "2026-03-09T15:00:00Z", "2026-03-09T16:00:00Z");
    const both = await Promise.all([log(id, { logged: 0 }), log(id, { logged: 0 })]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(both.find((r) => !r.ok)).toMatchObject({ time: { logged: 45 } });
    expect(await entries("2026-03-09")).toHaveLength(1);
  });

  it("says who was there, and starts with no hours for a meeting that's down for whole days, on the day it's down for", async () => {
    const call = await meeting(contractDispute, "2026-03-17T15:00:00Z", "2026-03-17T15:20:00Z");
    await server("update public.meeting_sessions set medium = 'phone' where id = $1", [call]);
    await server("insert into public.meeting_participants (session_id, workspace_id, guest_name, added_by) values ($1, $2, 'Mara Quinlan', $3)", [call, SEED.firmId, dana]);
    await server("insert into public.meeting_participants (session_id, workspace_id, user_id, added_by) values ($1, $2, $3, $3)", [call, SEED.firmId, dana]);
    expect(await time(call)).toMatchObject({ minutes: 20, words: "Phone call with Mara Quinlan" });
    // Midnight to midnight in Sydney, which is the day before in New York.
    const allDay = await meeting(contractDispute, "2026-03-17T13:00:00Z", "2026-03-19T13:00:00Z");
    await server("update public.meeting_sessions set time_zone = 'Australia/Sydney' where id = $1", [allDay]);
    expect(await time(allDay)).toMatchObject({ minutes: null, day: "2026-03-18" });
  });

  it("goes only where and when they were shown, and only as who filled it in", async () => {
    const id = await meeting(contractDispute, "2026-03-11T15:00:00Z", "2026-03-11T16:00:00Z");
    for (const was of [{ matter: leaseRenewal }, { day: "2026-03-08" }])
      expect(await log(id, was)).toMatchObject({ ok: false, message: expect.stringContaining("This meeting was moved"), time: { day: "2026-03-11", matter: { id: contractDispute } } });
    expect(await log(id, { from: sam })).toMatchObject({ ok: false, message: expect.stringContaining("signed in as someone else") });
    for (const bad of [{ minutes: 0 }, { minutes: 1_441 }, { minutes: 1.5 }, { billable: "free" }, { narrative: "x".repeat(2_001) }, { rateCents: 1 }, { timekeeperId: sam }]) expect(await log(id, bad)).toMatchObject({ ok: false });
    expect(await entries("2026-03-11")).toEqual([]);
  });

  it("says which meeting it was from, on the matter the meeting is on by then", async () => {
    const id = await meeting(contractDispute, "2026-03-05T15:00:00Z", "2026-03-05T16:00:00Z");
    const from = () => server<{ matter: string; meeting: string }>("select matter_id::text as matter, meeting_id::text as meeting from public.time_entries where work_date = '2026-03-05' and workspace_id = $1", [SEED.firmId]);
    // It went to another matter while the dialog was open: nothing is saved, and they see where it is now.
    await server("update public.meeting_sessions set matter_id = $2, client_id = (select client_id from public.matters where id = $2) where id = $1", [id, leaseRenewal]);
    expect(await log(id, { matter: contractDispute })).toMatchObject({ ok: false, time: { matter: { id: leaseRenewal } } });
    expect(await from()).toEqual([]);
    expect(await log(id)).toEqual({ ok: true });
    expect(await from()).toEqual([{ matter: leaseRenewal, meeting: id }]);
  });

  it("isn't for a meeting on no matter, or one they can't open", async () => {
    const unfiled = await meeting(null, "2026-03-12T15:00:00Z", "2026-03-12T16:00:00Z");
    expect([await meetingTime(unfiled), await log(unfiled), await meetingTime("x"), await meetingTime(randomUUID())]).toEqual([NONE, NONE, NONE, NONE]);
    const walled = await meeting(ridgewayAcquisition, "2026-03-12T15:00:00Z", "2026-03-12T16:00:00Z");
    as("priya");
    expect([await meetingTime(walled), await log(walled)]).toEqual([NONE, NONE]);
    expect(await entries("2026-03-12")).toEqual([]);
  });

  it("isn't for staff, or for somebody who can only view the matter", async () => {
    const id = await meeting(contractDispute, "2026-03-13T15:00:00Z", "2026-03-13T16:00:00Z");
    member = await memberOf(db, ALEX, SEED.firmId);
    expect(await recordsTime()).toBe(false);
    expect([await meetingTime(id), await log(id)]).toEqual([NONE, NONE]);
    await server("update public.workspace_members set role = 'attorney' where user_id = $1", [ALEX]);
    member = await memberOf(db, ALEX, SEED.firmId);
    expect(await recordsTime()).toBe(true);
    // A share to view counts on a matter that's kept to its team.
    const [was] = await server<{ access: string }>("select access from public.matters where id = $1", [contractDispute]);
    await server("update public.matters set access = 'team' where id = $1", [contractDispute]);
    await server("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, created_at) values ($1, $2, $3, 'viewer', $4, now())", [SEED.firmId, ALEX, contractDispute, dana]);
    try {
      expect([await meetingTime(id), await log(id)]).toEqual([NONE, NONE]);
    } finally {
      await server("update public.matters set access = $2 where id = $1", [contractDispute, was!.access]);
    }
    expect(await entries("2026-03-13")).toEqual([]);
  });

  it("takes none before the meeting starts, when it was canceled, or once the matter is closed", async () => {
    const later = await meeting(contractDispute, "2999-03-16T15:00:00Z", "2999-03-16T16:00:00Z");
    expect((await time(later)).closed).toBe("not_started");
    expect(await log(later)).toMatchObject({ ok: false });
    const canceled = await meeting(contractDispute, "2026-03-16T15:00:00Z", "2026-03-16T16:00:00Z");
    await server("update public.meeting_sessions set state = 'canceled' where id = $1", [canceled]);
    expect((await time(canceled)).closed).toBe("canceled");
    expect(await log(canceled)).toMatchObject({ ok: false });
    const over = await meeting(leaseRenewal, "2026-03-16T15:00:00Z", "2026-03-16T16:00:00Z");
    expect((await time(over)).closed).toBeNull();
    await server("update public.matters set status = 'closed' where id = $1", [leaseRenewal]);
    expect((await time(over)).closed).toBe("matter");
    expect(await log(over)).toMatchObject({ ok: false });
    expect(await entries("2026-03-16")).toEqual([]);
  });
});
