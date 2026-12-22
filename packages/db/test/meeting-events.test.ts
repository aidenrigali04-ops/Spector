import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M7 Meetings, slice 3: a meeting opened from a calendar event. One occurrence is one meeting, whoever opens it and
 * from wherever; moving the event keeps it; and only someone who can open the event can open its meeting, so a
 * colleague who sees only "busy" is kept out. Hale & Ortiz LLP is synthetic; every name is invented.
 *
 * Sam organizes. Dev is an attorney on nothing walled. Priya leads the walled Falcon matter.
 */
const RACHEL = "00000000-0000-4000-8000-0000000c7c01"; // owner
const SAM = "00000000-0000-4000-8000-0000000c7c02";
const PRIYA = "00000000-0000-4000-8000-0000000c7c03";
const DEV = "00000000-0000-4000-8000-0000000c7c04";
const NY = "America/New_York";

let db: TestPg;
let firm: string;
let acme: string;
let acmeMatter: string;
let falcon: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;
/** Who the rest of the transaction acts as (each asUser block is rolled back at its end). */
const actAs = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

async function refused(tx: TestTx, write: () => Promise<unknown>): Promise<{ code?: string; message?: string }> {
  await tx.query("savepoint refused");
  try {
    await write();
  } catch (err) {
    await tx.query("rollback to savepoint refused");
    return err as { code?: string; message?: string };
  }
  await tx.query("release savepoint refused");
  throw new Error("The write went through");
}

interface Ev {
  kind?: string;
  title?: string;
  matter?: string | null;
  starts?: string;
  ends?: string;
  recurrence?: string | null;
  visibility?: string;
  series?: string | null;
  occurrence?: string | null;
}
const event = (tx: TestTx, e: Ev = {}) =>
  id(
    `insert into public.events (workspace_id, kind, title, matter_id, all_day, starts_at, ends_at, time_zone, recurrence, visibility, series_id, occurrence)
     values ($1, $2::public.event_kind, $3, $4, false, $5, $6, $7, $8, $9, $10, $11) returning id`,
    [
      firm,
      e.kind ?? "meeting",
      e.title ?? "Acme strategy meeting",
      e.matter === undefined ? acmeMatter : e.matter,
      e.starts ?? "2027-03-09T15:00:00Z",
      e.ends ?? "2027-03-09T16:00:00Z",
      NY,
      e.recurrence ?? null,
      e.visibility ?? "default",
      e.series ?? null,
      e.occurrence ?? null,
    ],
    tx,
  );
const meetingFor = async (tx: TestTx, e: string, at: string | null = null) =>
  (await one<{ id: string }>("select public.meeting_for_event($1, $2) as id", [e, at], tx)).id;
const sessionRow = (tx: TestTx, s: string) =>
  one<{ title: string; starts_at: Date; ends_at: Date; organizer_id: string; created_by: string; matter_id: string; event_id: string; occurrence: string | null } | undefined>(
    "select title, starts_at, ends_at, organizer_id, created_by, matter_id, event_id, occurrence from public.meeting_sessions where id = $1",
    [s],
    tx,
  );

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'attorney')", [firm, SAM, PRIYA, DEV]);
  acme = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Acme Supply Co', 'client', $2) returning id", [firm, RACHEL]);
  acmeMatter = await id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Acme supply dispute', 'open', 'Litigation', $3) returning id", [
    firm,
    acme,
    RACHEL,
  ]);
  const falconClient = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'client', $2) returning id", [firm, RACHEL]);
  falcon = await id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Falcon acquisition', 'walled', 'Corporate', $3) returning id", [
    firm,
    falconClient,
    PRIYA,
  ]);
}, 60_000);

describe("one meeting per occurrence", () => {
  it("opening an event twice, as two people, gives one meeting, run by the event's organizer", async () => {
    const { e, first, again, sams, row } = await asUser(db, SAM, async (tx) => {
      const e = await event(tx, { title: "Acme kickoff" });
      await actAs(tx, DEV);
      const first = await meetingFor(tx, e);
      const again = await meetingFor(tx, e);
      await actAs(tx, SAM);
      const sams = await meetingFor(tx, e);
      return { e, first, again, sams, row: await sessionRow(tx, first) };
    });
    expect(again).toBe(first);
    expect(sams).toBe(first);
    expect(row).toMatchObject({ title: "Acme kickoff", organizer_id: SAM, created_by: DEV, matter_id: acmeMatter, event_id: e, occurrence: null });
    expect(row!.starts_at.toISOString()).toBe("2027-03-09T15:00:00.000Z");
  });

  it("moving the event keeps its meeting, and a meeting still to come follows the new time", async () => {
    await asUser(db, SAM, async (tx) => {
      const e = await event(tx, { title: "Acme deposition prep" });
      const s = await meetingFor(tx, e);
      await tx.query("update public.events set starts_at = '2027-03-10T18:00:00Z', ends_at = '2027-03-10T19:30:00Z' where id = $1", [e]);
      expect(await meetingFor(tx, e)).toBe(s);
      const row = await sessionRow(tx, s);
      expect([row!.starts_at.toISOString(), row!.ends_at.toISOString()]).toEqual(["2027-03-10T18:00:00.000Z", "2027-03-10T19:30:00.000Z"]);
    });
  });

  it("each time of a series is its own meeting, and one time moved on its own keeps its meeting", async () => {
    await asUser(db, SAM, async (tx) => {
      const series = await event(tx, { title: "Acme weekly sync", starts: "2027-03-02T15:00:00Z", ends: "2027-03-02T15:30:00Z", recurrence: "FREQ=WEEKLY;BYDAY=TU" });
      const ninth = "2027-03-09T15:00:00.000Z";
      const s9 = await meetingFor(tx, series, ninth);
      const s16 = await meetingFor(tx, series, "2027-03-16T15:00:00.000Z");
      expect(s16).not.toBe(s9);
      expect((await sessionRow(tx, s9))!.starts_at.toISOString()).toBe(ninth);
      expect((await sessionRow(tx, s9))!.ends_at.toISOString()).toBe("2027-03-09T15:30:00.000Z");
      // The 9th moves to the 10th: an exception keyed on the 9th, which opens the same meeting.
      const moved = await event(tx, { title: "Acme weekly sync", starts: "2027-03-10T15:00:00Z", ends: "2027-03-10T15:30:00Z", series, occurrence: ninth });
      expect(await meetingFor(tx, moved)).toBe(s9);
      expect(await meetingFor(tx, series, ninth)).toBe(s9);
      expect((await sessionRow(tx, s9))!.starts_at.toISOString()).toBe("2027-03-10T15:00:00.000Z");
      expect((await refused(tx, () => meetingFor(tx, series))).message).toBe("Which time of the repeating event isn't clear.");
    });
  });

  it("a deadline or out of office has no meeting; a meeting can still be made with no event", async () => {
    await asUser(db, SAM, async (tx) => {
      const deadline = await id(
        `insert into public.events (workspace_id, kind, title, matter_id, all_day, start_date, end_date, time_zone)
         values ($1, 'deadline', 'Answer due', $2, true, '2027-03-12', '2027-03-13', $3) returning id`,
        [firm, acmeMatter, NY],
        tx,
      );
      expect((await refused(tx, () => meetingFor(tx, deadline))).code).toBe("23514");
      const plain = await id(
        `insert into public.meeting_sessions (workspace_id, title, matter_id, starts_at, ends_at, time_zone)
         values ($1, 'Hallway chat', $2, '2027-03-09T19:00:00Z', '2027-03-09T19:15:00Z', $3) returning id`,
        [firm, acmeMatter, NY],
        tx,
      );
      expect((await sessionRow(tx, plain))!.event_id).toBeNull();
    });
  });
});

describe("only someone who can open the event", () => {
  it("a colleague who sees only busy can't make or read its meeting, whatever their matter access", async () => {
    await asUser(db, SAM, async (tx) => {
      const e = await event(tx, { title: "Acme settlement authority", visibility: "private" });
      const s = await meetingFor(tx, e);
      expect(await sessionRow(tx, s)).toMatchObject({ title: "Acme settlement authority" });
      await actAs(tx, DEV);
      expect((await refused(tx, () => meetingFor(tx, e))).code).toBe("P0002");
      expect(await sessionRow(tx, s)).toBeUndefined();
      expect((await tx.query("select 1 from public.meeting_notes where session_id = $1", [s])).rows).toEqual([]);
      // Nor can they note on it, or squat its link with a meeting of their own.
      expect((await refused(tx, () => tx.query("insert into public.meeting_notes (session_id, workspace_id, body) values ($1, $2, 'x')", [s, firm]))).code).toBe("42501");
      expect(
        (
          await refused(tx, () =>
            tx.query(
              `insert into public.meeting_sessions (workspace_id, title, matter_id, starts_at, ends_at, time_zone, event_id)
               values ($1, 'Mine', $2, '2027-03-09T15:00:00Z', '2027-03-09T16:00:00Z', $3, $4)`,
              [firm, acmeMatter, NY, e],
            ),
          )
        ).code,
      ).toBe("23503");
    });
  });

  it("a walled matter's event's meeting is its team's alone", async () => {
    await asUser(db, PRIYA, async (tx) => {
      const e = await event(tx, { title: "Falcon diligence", matter: falcon });
      const s = await meetingFor(tx, e);
      expect(await sessionRow(tx, s)).toMatchObject({ title: "Falcon diligence" });
      await actAs(tx, DEV);
      expect((await refused(tx, () => meetingFor(tx, e))).code).toBe("P0002");
      expect(await sessionRow(tx, s)).toBeUndefined();
    });
  });

  it("the link never changes; an event emptied from the trash leaves its meeting, unlinked", async () => {
    await asUser(db, SAM, async (tx) => {
      const e = await event(tx, { title: "Acme witness interview" });
      const other = await event(tx, { title: "Acme other" });
      const s = await meetingFor(tx, e);
      expect((await refused(tx, () => tx.query("update public.meeting_sessions set event_id = $2 where id = $1", [s, other]))).code).toBe("42501");
      // Emptying the trash is the server's: as the database itself, then back to Sam.
      await tx.exec("reset role");
      await tx.query("delete from public.events where id = $1", [e]);
      await tx.exec("set local role authenticated");
      expect(await sessionRow(tx, s)).toMatchObject({ title: "Acme witness interview", event_id: null });
    });
  });
});

describe("the timeline", () => {
  it("lists a matter's and a client's started meetings, not a canceled one or one still to come", async () => {
    const titles = await asUser(db, SAM, async (tx) => {
      const past = await event(tx, { title: "Acme debrief", starts: "2026-11-03T15:00:00Z", ends: "2026-11-03T16:00:00Z" });
      await meetingFor(tx, past);
      const off = await event(tx, { title: "Acme canceled call", starts: "2026-11-04T15:00:00Z", ends: "2026-11-04T16:00:00Z" });
      await tx.query("update public.meeting_sessions set state = 'canceled' where id = $1", [await meetingFor(tx, off)]);
      const list = async (object: string, target: string) =>
        (await tx.query<{ title: string }>("select title from public.timeline($1, $2, array['session'])", [object, target])).rows.map((r) => r.title);
      return { matter: await list("matter", acmeMatter), client: await list("client", acme) };
    });
    expect(titles.matter).toContain("Acme debrief");
    expect(titles.matter).not.toContain("Acme canceled call");
    expect(titles.matter).not.toContain("Acme kickoff");
    expect(titles.client).toContain("Acme debrief");
  });

  it("keeps a walled matter's meeting off the timeline of anyone off its team", async () => {
    const counts = await asUser(db, PRIYA, async (tx) => {
      const e = await event(tx, { title: "Falcon board debrief", matter: falcon, starts: "2026-11-05T15:00:00Z", ends: "2026-11-05T16:00:00Z" });
      await meetingFor(tx, e);
      const count = async () => (await tx.query("select 1 from public.timeline('matter', $1, array['session'])", [falcon])).rows.length;
      const hers = await count();
      await actAs(tx, DEV);
      return { hers, his: await count() };
    });
    expect(counts).toEqual({ hers: 1, his: 0 });
  });
});
