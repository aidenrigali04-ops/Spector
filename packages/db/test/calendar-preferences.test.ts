import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M2 Calendar, slice 5c: calendar preferences. Each member keeps their own week start, clock and time zones, reads
 * and writes only their own row, and loses it when they leave the firm. Hale & Ortiz LLP is synthetic.
 */
const RACHEL = "00000000-0000-4000-8000-0000000c5a01"; // owner
const SAM = "00000000-0000-4000-8000-0000000c5a02"; // attorney
const OLU = "00000000-0000-4000-8000-0000000c5a03"; // another firm's owner

let db: TestPg;
let firm: string;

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

const save = (tx: TestTx, values: { week_start?: number; clock?: string; time_zone?: string | null; second_time_zone?: string | null }) =>
  tx.query(
    `insert into public.calendar_preferences (workspace_id, week_start, clock, time_zone, second_time_zone) values ($1, $2, $3, $4, $5)
     on conflict (workspace_id, user_id) do update set week_start = excluded.week_start, clock = excluded.clock,
       time_zone = excluded.time_zone, second_time_zone = excluded.second_time_zone`,
    [firm, values.week_start ?? 0, values.clock ?? "12", values.time_zone ?? null, values.second_time_zone ?? null],
  );
const mine = async (tx: TestTx) =>
  (await tx.query<{ user_id: string; week_start: number; clock: string; time_zone: string | null; second_time_zone: string | null }>(
    "select user_id, week_start, clock, time_zone, second_time_zone from public.calendar_preferences order by user_id",
  )).rows;

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, OLU, "olu.ade@brightline.example");
  firm = (await db.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]))
    .rows[0]!.id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, SAM]);
  await db.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1)", [OLU]);
}, 60_000);

describe("calendar preferences", () => {
  it("a member saves and changes their own, and sees no one else's", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await save(tx, { week_start: 1, clock: "24", time_zone: "Europe/London", second_time_zone: "America/Los_Angeles" });
      await save(tx, { week_start: 1, clock: "24", time_zone: "Europe/London" });
      const sam = await mine(tx);
      await actAs(tx, RACHEL);
      await save(tx, {});
      return { sam, rachel: await mine(tx) };
    });
    expect(got.sam).toEqual([{ user_id: SAM, week_start: 1, clock: "24", time_zone: "Europe/London", second_time_zone: null }]);
    expect(got.rachel).toEqual([{ user_id: RACHEL, week_start: 0, clock: "12", time_zone: null, second_time_zone: null }]);
  });

  it("refuses another firm, someone else's row, and values out of range", async () => {
    await asUser(db, OLU, async (tx) => {
      expect(await refused(tx, () => save(tx, {}))).toBe("42501");
    });
    await asUser(db, SAM, async (tx) => {
      expect(await refused(tx, () => tx.query("insert into public.calendar_preferences (workspace_id, user_id) values ($1, $2)", [firm, RACHEL]))).toBe("42501");
      expect(await refused(tx, () => save(tx, { week_start: 3 }))).toBe("23514");
      expect(await refused(tx, () => save(tx, { clock: "36" }))).toBe("23514");
      expect(await refused(tx, () => save(tx, { time_zone: "Not a zone; drop table" }))).toBe("23514");
    });
  });

  it("goes when the member leaves the firm", async () => {
    await asUser(db, SAM, (tx) => save(tx, { clock: "24" }));
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, SAM]);
    const left = await db.query("select 1 from public.calendar_preferences where user_id = $1", [SAM]);
    expect(left.rows).toEqual([]);
  });
});
