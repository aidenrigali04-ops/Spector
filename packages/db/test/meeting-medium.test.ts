import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M7 Meetings redesign, R1: a meeting's medium (video, phone or in person), set by Quick note. Its organizer sets
 * it; a colleague who reads the meeting reads it but can't change it; a walled-off colleague doesn't see the
 * meeting at all; and nothing outside the three ways is kept. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000c7e01"; // owner, off the wall
const SAM = "00000000-0000-4000-8000-0000000c7e02"; // attorney, organizes
const PRIYA = "00000000-0000-4000-8000-0000000c7e03"; // attorney, leads the walled matter
const NY = "America/New_York";

let db: TestPg;
let firm: string;
let falcon: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;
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

/** A meeting Sam starts now, as Quick note does. */
const quickNote = (tx: TestTx, medium: string | null, matter: string | null = null) =>
  id(
    `insert into public.meeting_sessions (workspace_id, title, matter_id, client_id, starts_at, ends_at, time_zone, medium)
     values ($1, 'Phone call', $2, (select client_id from public.matters where id = $2), now(), now() + interval '30 minutes', $3, $4)
     returning id`,
    [firm, matter, NY, medium],
    tx,
  );
const mediumOf = async (tx: TestTx, s: string) =>
  (await tx.query<{ medium: string | null }>("select medium from public.meeting_sessions where id = $1", [s])).rows[0]?.medium;

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney')", [firm, SAM, PRIYA]);
  const falconClient = await id(
    "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'client', $2) returning id",
    [firm, RACHEL],
  );
  falcon = await id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Falcon acquisition', 'walled', 'Corporate', $3) returning id", [
    firm,
    falconClient,
    PRIYA,
  ]);
}, 60_000);

describe("a meeting's medium", () => {
  it("is kept as phone, in person or video, and unset by default", async () => {
    await asUser(db, SAM, async (tx) => {
      expect(await mediumOf(tx, await quickNote(tx, "phone"))).toBe("phone");
      expect(await mediumOf(tx, await quickNote(tx, "in_person"))).toBe("in_person");
      expect(await mediumOf(tx, await quickNote(tx, "video"))).toBe("video");
      expect(await mediumOf(tx, await quickNote(tx, null))).toBeNull();
    });
  });

  it("refuses anything else", async () => {
    await asUser(db, SAM, async (tx) => {
      expect(await refused(tx, () => quickNote(tx, "carrier pigeon"))).toBe("23514");
    });
  });

  it("is changed by the organizer alone", async () => {
    await asUser(db, SAM, async (tx) => {
      const s = await quickNote(tx, "phone");
      await tx.query("update public.meeting_sessions set medium = 'in_person' where id = $1", [s]);
      expect(await mediumOf(tx, s)).toBe("in_person");
      // Rachel reads it (nothing is walled) but her update matches no row she may change.
      await actAs(tx, RACHEL);
      expect(await mediumOf(tx, s)).toBe("in_person");
      const r = await tx.query("update public.meeting_sessions set medium = 'video' where id = $1", [s]);
      expect(r.affectedRows ?? 0).toBe(0);
      expect(await mediumOf(tx, s)).toBe("in_person");
    });
  });

  it("is hidden with the meeting from someone walled off its matter", async () => {
    await asUser(db, PRIYA, async (tx) => {
      const s = await quickNote(tx, "phone", falcon);
      expect(await mediumOf(tx, s)).toBe("phone");
      await actAs(tx, SAM);
      expect(await mediumOf(tx, s)).toBeUndefined();
    });
  });
});
