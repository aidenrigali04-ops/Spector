import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M2 Calendar, slice 5d: an imported event keeps its file's UID, once per organizer, so importing the same file again
 * finds it; and busy time for an event a colleague can't read says only whether each person attends. Hale & Ortiz
 * LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000e0d01"; // owner
const SAM = "00000000-0000-4000-8000-0000000e0d02"; // attorney
const DEV = "00000000-0000-4000-8000-0000000e0d03"; // attorney

let db: TestPg;
let firm: string;

const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await on.query<{ id: string }>(sql, params)).rows[0]!.id;
const actAs = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

async function refused(tx: TestTx, write: () => Promise<unknown>): Promise<string | undefined> {
  await tx.query("savepoint refused");
  try {
    await write();
  } catch (err) {
    await tx.query("rollback to savepoint refused");
    return (err as { code?: string }).code;
  }
  await tx.query("release savepoint refused");
  throw new Error("The write went through");
}

/** A weekly-on-Tuesday meeting, 10 to 11 AM in New York from Tue Dec 15, 2026, organized by whoever is acting. */
const event = (tx: TestTx, e: { uid?: string | null; visibility?: string; recurrence?: string | null; seriesId?: string; occurrence?: string } = {}) =>
  id(
    `insert into public.events (workspace_id, kind, title, all_day, starts_at, ends_at, time_zone, recurrence, visibility, ics_uid, series_id, occurrence)
     values ($1, 'meeting', 'Imported', false, '2026-12-15T15:00:00Z', '2026-12-15T16:00:00Z', 'America/New_York', $2, $3, $4, $5, $6) returning id`,
    [firm, e.recurrence === undefined ? (e.seriesId ? null : "FREQ=WEEKLY;BYDAY=TU") : e.recurrence, e.visibility ?? "default", e.uid ?? null, e.seriesId ?? null, e.occurrence ?? null],
    tx,
  );
const DEC_22 = "2026-12-22T15:00:00.000Z";
const DEC_29 = "2026-12-29T15:00:00.000Z";
const DECEMBER = ["2026-12-14T00:00:00Z", "2027-01-04T00:00:00Z"];

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by, timezone) values ('org', 'Hale & Ortiz LLP', $1, 'America/New_York') returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney')", [firm, SAM, DEV]);
}, 60_000);

describe("imported events", () => {
  it("keep their file's UID once per organizer; an event in the trash or an exception doesn't count", async () => {
    await asUser(db, SAM, async (tx) => {
      const first = await event(tx, { uid: "weekly-1@example.com" });
      expect(await refused(tx, () => event(tx, { uid: "weekly-1@example.com" }))).toBe("23505");
      await event(tx, { uid: "weekly-1@example.com", seriesId: first, occurrence: DEC_22 });
      await actAs(tx, DEV);
      await event(tx, { uid: "weekly-1@example.com" });
      await actAs(tx, SAM);
      await tx.query("update public.events set deleted_at = now() where id = $1", [first]);
      await event(tx, { uid: "weekly-1@example.com" });
      expect(await refused(tx, () => event(tx, { uid: "x".repeat(256) }))).toBe("23514");
      expect(await refused(tx, () => event(tx, { uid: "" }))).toBe("23514");
    });
  });
});

describe("busy time", () => {
  it("says only whether each person attends a series a colleague can't read", async () => {
    const rows = await asUser(db, SAM, async (tx) => {
      const series = await event(tx, { visibility: "private" });
      await tx.query("insert into public.event_guests (event_id, workspace_id, user_id) values ($1, $2, $3)", [series, firm, DEV]);
      await actAs(tx, DEV);
      await tx.query("update public.event_guests set response = 'maybe' where event_id = $1 and user_id = $2", [series, DEV]);
      const answer = (at: string, response: string) =>
        tx.query("insert into public.event_occurrence_answers (event_id, workspace_id, occurrence, user_id, response) values ($1, $2, $3, $4, $5)", [series, firm, at, DEV, response]);
      await answer(DEC_22, "yes");
      await answer(DEC_29, "no");
      await actAs(tx, RACHEL);
      const read = async (fn: string) =>
        (await tx.query<Record<string, unknown>>(`select member_id, attends, attending from public.${fn}($1, $2::uuid[], $3, $4) order by member_id`, [firm, [SAM, DEV], ...DECEMBER])).rows;
      return { blocks: await read("busy_blocks"), busy: await read("member_busy") };
    });
    // Maybe and yes are both "attends"; only the 29th, which Dev declined, differs from the series.
    const expected = [
      { member_id: SAM, attends: true, attending: {} },
      { member_id: DEV, attends: true, attending: { [DEC_29]: false } },
    ].sort((a, b) => a.member_id.localeCompare(b.member_id));
    expect(rows.blocks).toEqual(expected);
    expect(rows.busy).toEqual(expected);
    expect(JSON.stringify(rows)).not.toMatch(/maybe|yes|"no"/);
  });
});
