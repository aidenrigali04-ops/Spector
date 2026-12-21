import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M2 Calendar, slice 6: the stamp an open calendar compares to know a colleague changed something. Hale & Ortiz LLP
 * and Birch Legal are synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000e0e01"; // owner
const SAM = "00000000-0000-4000-8000-0000000e0e02"; // attorney
const OTHER = "00000000-0000-4000-8000-0000000e0e03"; // another firm's owner

let db: TestPg;
let firm: string;

const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await on.query<{ id: string }>(sql, params)).rows[0]!.id;
const actAs = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
const stamp = async (tx: TestTx) => (await tx.query<{ v: string | null }>("select public.calendar_version($1) as v", [firm])).rows[0]!.v;

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, OTHER, "olu.birch@birchlegal.example");
  firm = await id("insert into public.workspaces (kind, name, created_by, timezone) values ('org', 'Hale & Ortiz LLP', $1, 'America/New_York') returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, SAM]);
  await id("insert into public.workspaces (kind, name, created_by, timezone) values ('org', 'Birch Legal', $1, 'America/New_York') returning id", [OTHER]);
}, 60_000);

describe("calendar_version", () => {
  it("changes when a colleague's private event, a guest or an answer does, and is nobody else's to read", async () => {
    await asUser(db, RACHEL, async (tx) => {
      const seen: (string | null)[] = [await stamp(tx)];
      await actAs(tx, SAM);
      const ev = await id(
        `insert into public.events (workspace_id, kind, title, visibility, all_day, starts_at, ends_at, time_zone)
         values ($1, 'meeting', 'Doctor', 'private', false, '2026-12-15T15:00:00Z', '2026-12-15T16:00:00Z', 'America/New_York') returning id`,
        [firm],
        tx,
      );
      await actAs(tx, RACHEL);
      seen.push(await stamp(tx));
      await actAs(tx, SAM);
      await tx.query("update public.events set starts_at = '2026-12-15T14:00:00Z' where id = $1", [ev]);
      await tx.query("update public.events set visibility = 'default' where id = $1", [ev]);
      await tx.query("insert into public.event_guests (event_id, workspace_id, user_id) values ($1, $2, $3)", [ev, firm, RACHEL]);
      await actAs(tx, RACHEL);
      seen.push(await stamp(tx));
      await tx.query("update public.event_guests set response = 'yes' where event_id = $1 and user_id = $2", [ev, RACHEL]);
      seen.push(await stamp(tx));
      await tx.query("update public.event_guests set note = 'Running late' where event_id = $1 and user_id = $2", [ev, RACHEL]);
      seen.push(await stamp(tx));
      expect(seen.every((s) => typeof s === "string" && s.length === 32)).toBe(true);
      expect(new Set(seen).size).toBe(seen.length);
      // Nothing changed, nothing new.
      expect(await stamp(tx)).toBe(seen.at(-1));
      await actAs(tx, OTHER);
      expect(await stamp(tx)).toBeNull();
    });
  });
});
