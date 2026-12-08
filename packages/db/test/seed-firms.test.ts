import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { generateFirm, SEED_NOW } from "../seed/generate";
import { seedFirms, type AccountMaker, type SeedResult } from "../seed/seed";
import { MATTERS, THREADS } from "../seed/story";
import { createTestDb, testSpectorDb, type TestPg } from "./harness";

/** Accounts the way Supabase Auth makes them: a row in auth.users, which fires the profile trigger. */
function directAccounts(db: TestPg): AccountMaker {
  return async ({ email, name, title }) => {
    const found = await db.query<{ id: string }>("select id from auth.users where email = $1", [email]);
    if (found.rows[0]) return { id: found.rows[0].id, created: false };
    const id = randomUUID();
    await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('display_name', $3::text, 'title', $4::text))", [
      id,
      email,
      name,
      title,
    ]);
    return { id, created: true };
  };
}

const count = async (db: TestPg, sql: string, params: unknown[]) => Number((await db.query<{ n: number }>(sql, params)).rows[0]!.n);

describe("the seeded firms", () => {
  let db: TestPg;
  let first: SeedResult;
  const generated = generateFirm(20261206, SEED_NOW);

  beforeAll(async () => {
    db = await createTestDb();
    first = await seedFirms(testSpectorDb(db), directAccounts(db));
  }, 120_000);

  it("seeds Hale & Ortiz: five people, 150 clients and every matter", async () => {
    expect(await count(db, "select count(*)::int as n from public.workspace_members where workspace_id = $1", [first.firmId])).toBe(5);
    expect(await count(db, "select count(*)::int as n from public.clients where workspace_id = $1", [first.firmId])).toBe(150);
    expect(await count(db, "select count(*)::int as n from public.matters where workspace_id = $1", [first.firmId])).toBe(
      Object.keys(MATTERS).length + generated.matters.length,
    );
    const roles = await db.query<{ role: string }>(
      "select m.role::text as role from public.workspace_members m where m.workspace_id = $1 and m.user_id = $2",
      [first.firmId, first.people.sofia],
    );
    expect(roles.rows[0]?.role).toBe("billing");
  });

  it("puts every matter on its lead's team, open to the firm", async () => {
    const r = await db.query<{ n: number }>(
      `select count(*)::int as n from public.matters m
       where m.workspace_id = $1
         and (m.access <> 'open' or not exists (select 1 from public.matter_team t where t.matter_id = m.id and t.user_id = m.lead_id and t.role = 'lead'))`,
      [first.firmId],
    );
    expect(r.rows[0]!.n).toBe(0);
  });

  it("runs Maria Lopez's conflict search, which finds the firm's old Oakhurst client", async () => {
    const r = await db.query<{ conflicts_status: string; checked: boolean; hits: { name: string }[] }>(
      // The matter keeps the hits as ids; the review names them for whoever reads it.
      "select conflicts_status::text, conflicts_checked_at is not null as checked, public.matter_conflict_review(id) -> 'hits' as hits from public.matters where workspace_id = $1 and number = '1150.001'",
      [first.firmId],
    );
    const lopez = r.rows[0]!;
    expect(lopez.conflicts_status).toBe("in_review");
    expect(lopez.checked).toBe(true);
    expect(lopez.hits.map((h) => h.name)).toContain("Oakhurst Logistics LLC");
  });

  it("pins Acme's note and fills Rachel's inbox", async () => {
    const pins = await db.query<{ body: string }>(
      `select a.body from public.record_pins p join public.activities a on a.id = p.activity_id
       join public.clients c on c.id = p.record_id where c.workspace_id = $1 and c.name = 'Acme Corp'`,
      [first.firmId],
    );
    expect(pins.rows[0]?.body).toMatch(/^Jordan prefers email/);
    expect(await count(db, "select count(*)::int as n from public.mail_threads where workspace_id = $1", [first.firmId])).toBe(THREADS.length);
    expect(await count(db, "select count(*)::int as n from public.mail_messages where workspace_id = $1", [first.firmId])).toBe(
      THREADS.reduce((n, t) => n + t.messages.length, 0),
    );
  });

  it("seeds Northgate Law with its owner and no clients", async () => {
    expect(await count(db, "select count(*)::int as n from public.workspace_members where workspace_id = $1 and role = 'owner'", [first.secondFirmId])).toBe(1);
    expect(await count(db, "select count(*)::int as n from public.clients where workspace_id = $1", [first.secondFirmId])).toBe(0);
  });

  it("adds nothing when run again", async () => {
    expect(first.added.length).toBeGreaterThan(5);
    const again = await seedFirms(testSpectorDb(db), directAccounts(db));
    expect(again.added).toEqual([]);
    expect(again.firmId).toBe(first.firmId);
    expect(await count(db, "select count(*)::int as n from public.clients where workspace_id = $1", [first.firmId])).toBe(150);
  }, 60_000);
});
