import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Settings, Record layouts, as its actions run: against a local Postgres on disk with the seeded firm
 * (Marrow & Lisle LLP), signed in as Dana, its owner, unless a test signs in as someone else.
 */

let db: SpectorDb | null = null;
let viewer: { id: string; role: string } = { id: SEED.people.dana, role: "owner" };

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: viewer.id, role: viewer.role, firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));

const { saveLayout, resetLayout } = await import("./actions");
const { layoutIn } = await import("@/server/crm/layouts");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
/** The layout as the server reads it now. */
const stored = (object: "client" | "matter") => db!.asServer((x) => layoutIn(x, { firm: { id: SEED.firmId } } as never, object));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-layouts-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  for (const key of ["deal_value", "tier", "referral", "fax"]) {
    await q("insert into public.property_definitions (workspace_id, object, key, label, type) values ($1, 'client', $2, $3, 'text')", [SEED.firmId, key, key]);
  }
}, 60_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  viewer = { id: SEED.people.dana, role: "owner" };
  await q("delete from public.record_layouts where workspace_id = $1", [SEED.firmId]);
  await q("update public.property_definitions set archived_at = null where workspace_id = $1", [SEED.firmId]);
});

describe("Settings, Record layouts", () => {
  it("saves a layout and reads it back, in its order, by who saved it", async () => {
    const first = await saveLayout({ object: "client", properties: ["tier", "deal_value"], seen: null });
    expect(first).toMatchObject({ ok: true, layout: { properties: ["tier", "deal_value"], updatedBy: "Dana Okafor" } });
    if (!first.ok) throw new Error(first.message);
    const again = await saveLayout({ object: "client", properties: ["referral", "tier"], seen: first.layout!.updatedAt });
    expect(again).toMatchObject({ ok: true, layout: { properties: ["referral", "tier"] } });
    expect((await stored("client"))?.properties).toEqual(["referral", "tier"]);
  });

  it("keeps an archived property in its place when the layout is saved again", async () => {
    const saved = await saveLayout({ object: "client", properties: ["fax", "tier", "referral"], seen: null });
    if (!saved.ok) throw new Error(saved.message);
    await q("update public.property_definitions set archived_at = now() where workspace_id = $1 and key = 'fax'", [SEED.firmId]);
    // The page lists only live properties; the archived one isn't among those chosen.
    const next = await saveLayout({ object: "client", properties: ["referral", "tier"], seen: saved.layout!.updatedAt });
    expect(next).toMatchObject({ ok: true, layout: { properties: ["fax", "referral", "tier"] } });
  });

  it("refuses to save over someone else's layout, and says who", async () => {
    const mine = await saveLayout({ object: "client", properties: ["tier"], seen: null });
    if (!mine.ok) throw new Error(mine.message);
    viewer = { id: SEED.people.sam, role: "admin" };
    await q("update public.workspace_members set role = 'admin' where workspace_id = $1 and user_id = $2", [SEED.firmId, SEED.people.sam]);
    try {
      expect(await saveLayout({ object: "client", properties: ["deal_value"], seen: mine.layout!.updatedAt })).toMatchObject({ ok: true });
      viewer = { id: SEED.people.dana, role: "owner" };
      // Dana saves from the page she opened before Sam's save, and from one opened before anything was saved.
      const message = "Sam Reyes changed this layout after you opened it, so your change wasn't saved. Open it again to see theirs.";
      expect(await saveLayout({ object: "client", properties: ["referral"], seen: mine.layout!.updatedAt })).toEqual({ ok: false, reason: "changed", by: "Sam Reyes", message });
      expect(await saveLayout({ object: "client", properties: ["referral"], seen: null })).toEqual({ ok: false, reason: "changed", by: "Sam Reyes", message });
      expect((await stored("client"))?.properties).toEqual(["deal_value"]);
    } finally {
      await q("update public.workspace_members set role = 'attorney' where workspace_id = $1 and user_id = $2", [SEED.firmId, SEED.people.sam]);
    }
  });

  it("lets only owners and admins change it", async () => {
    viewer = { id: SEED.people.sam, role: "attorney" };
    const refused = { ok: false, reason: "forbidden", message: "Only owners and admins change the firm's record layouts." };
    expect(await saveLayout({ object: "client", properties: ["tier"], seen: null })).toEqual(refused);
    viewer = { id: SEED.people.dana, role: "owner" };
    const saved = await saveLayout({ object: "client", properties: ["tier"], seen: null });
    if (!saved.ok) throw new Error(saved.message);
    viewer = { id: SEED.people.sam, role: "attorney" };
    expect(await saveLayout({ object: "client", properties: ["referral"], seen: saved.layout!.updatedAt })).toEqual(refused);
    expect(await resetLayout({ object: "client", seen: saved.layout!.updatedAt })).toEqual(refused);
    expect((await stored("client"))?.properties).toEqual(["tier"]);
  });

  it("puts the default back, and says why a layout can't be saved", async () => {
    const saved = await saveLayout({ object: "client", properties: ["tier"], seen: null });
    if (!saved.ok) throw new Error(saved.message);
    expect(await resetLayout({ object: "client", seen: saved.layout!.updatedAt })).toEqual({ ok: true, layout: null });
    expect(await stored("client")).toBeNull();

    expect(await saveLayout({ object: "client", properties: ["tier", "tier"], seen: null })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await saveLayout({ object: "client", properties: ["no_such_thing"], seen: null })).toEqual({
      ok: false,
      reason: "invalid",
      message: "The layout names a property the firm doesn't have.",
    });
    expect(await saveLayout({ object: "client", properties: ["x'); drop table public.clients; --"], seen: null })).toMatchObject({ ok: false, reason: "invalid" });
  });
});
