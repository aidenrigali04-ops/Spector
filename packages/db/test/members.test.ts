import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { listFirmPeople, listSeedMembers, memberOf, recordSession, SEED, type SpectorDb } from "../src";
import { createTestDb, seedTestFirm, testSpectorDb } from "./harness";

let pg: PGlite;
let db: SpectorDb;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 60_000);

describe("members", () => {
  it("lists the seeded people in sign-in order", async () => {
    const people = await listSeedMembers(db);
    expect(people).toEqual([
      { userId: SEED.people.dana, firmId: SEED.firmId, firmName: "Marrow & Lisle LLP", name: "Dana Okafor", email: "dana@example.com", role: "owner" },
      { userId: SEED.people.sam, firmId: SEED.firmId, firmName: "Marrow & Lisle LLP", name: "Sam Reyes", email: "sam@example.com", role: "attorney" },
      { userId: SEED.people.priya, firmId: SEED.firmId, firmName: "Marrow & Lisle LLP", name: "Priya Natarajan", email: "priya@example.com", role: "paralegal" },
    ]);
  });

  it("finds a member of the firm, and nobody outside it", async () => {
    expect((await memberOf(db, SEED.people.sam, SEED.firmId))?.role).toBe("attorney");
    expect(await memberOf(db, SEED.people.sam, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("records a sign-in as the member", async () => {
    const before = await pg.query<{ n: number }>("select count(*)::int as n from public.audit_events");
    await recordSession(db, { userId: SEED.people.priya, firmId: SEED.firmId }, "signed_in");
    const rows = await pg.query<{ action: string; actor_id: string }>(
      "select action, actor_id from public.audit_events order by id desc limit 1",
    );
    expect(rows.rows).toEqual([{ action: "signed_in", actor_id: SEED.people.priya }]);
    const after = await pg.query<{ n: number }>("select count(*)::int as n from public.audit_events");
    expect(after.rows[0]!.n).toBe(before.rows[0]!.n + 1);
  });

  it("a person removed from the firm is no longer a member", async () => {
    const OTHER = "00000000-0000-4000-8000-0000000000bb";
    await pg.query("insert into auth.users (id, email) values ($1, 'gone@example.com')", [OTHER]);
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'staff')", [SEED.firmId, OTHER]);
    expect((await memberOf(db, OTHER, SEED.firmId))?.role).toBe("staff");
    await pg.query("delete from public.workspace_members where user_id = $1 and workspace_id = $2", [OTHER, SEED.firmId]);
    expect(await memberOf(db, OTHER, SEED.firmId)).toBeNull();
  });

  it("lists the firm's people, as a member reads them: names and roles only", async () => {
    const people = await listFirmPeople(db, { userId: SEED.people.priya, firmId: SEED.firmId });
    expect(people).toEqual([
      { userId: SEED.people.dana, name: "Dana Okafor", role: "owner" },
      { userId: SEED.people.priya, name: "Priya Natarajan", role: "paralegal" },
      { userId: SEED.people.sam, name: "Sam Reyes", role: "attorney" },
    ]);
  });

  it("lists no one for a firm the person is not in", async () => {
    expect(await listFirmPeople(db, { userId: SEED.people.priya, firmId: "00000000-0000-4000-8000-000000000000" })).toEqual([]);
  });
});
