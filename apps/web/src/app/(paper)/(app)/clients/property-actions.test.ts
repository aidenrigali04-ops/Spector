import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A firm's own property edited on a record, as saveProperty and the history route run it: against a local
 * Postgres on disk with the seeded firm (Marrow & Lisle LLP), signed in as Dana, its owner, unless a test
 * signs in as someone else.
 */

let db: SpectorDb | null = null;
let viewer: { id: string; role: string } = { id: SEED.people.dana, role: "owner" };

vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: viewer.id, role: viewer.role, firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));
// The /api/crm routes turn a visitor away first (C1's refuseVisitor); here someone is signed in.
vi.mock("@/lib/member", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/member")>()),
  currentMember: async () => ({ userId: viewer.id, firmId: SEED.firmId, role: viewer.role }),
}));

const { saveProperty } = await import("./property-actions");
const { GET: history } = await import("@/app/api/crm/history/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
const { bellhaven } = SEED.clients;
let dir: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const valuesOf = async (client: string) => (await q<{ p: Record<string, unknown> }>("select properties as p from public.clients where id = $1", [client]))[0]!.p;
const define = (object: string, key: string, label: string, type: string, options: { value: string; label: string }[] = []) =>
  q("insert into public.property_definitions (workspace_id, object, key, label, type, options) values ($1, $2, $3, $4, $5, $6)", [
    SEED.firmId,
    object,
    key,
    label,
    type,
    JSON.stringify(options),
  ]);
const save = (property: string, value: unknown, expected: unknown = null, object: "client" | "matter" = "client", id: string = bellhaven) =>
  saveProperty({ object, id, property, expected: expected as never, value: value as never });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-custom-values-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await define("client", "deal_value", "Deal value", "money");
  await define("client", "tier", "Tier", "choice", [
    { value: "gold", label: "Gold" },
    { value: "silver", label: "Silver" },
  ]);
  await define("client", "fax", "Fax", "text");
  await define("matter", "court", "Court", "text");
  await q("update public.property_definitions set archived_at = now() where workspace_id = $1 and key = 'fax'", [SEED.firmId]);
}, 60_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  viewer = { id: SEED.people.dana, role: "owner" };
});

describe("a firm's own property on a record", () => {
  it("saves a value as its type, and keeps its history", async () => {
    expect(await save("properties.deal_value", "$1,250.50")).toEqual({ ok: true, value: 1250.5 });
    expect(await save("properties.tier", "gold")).toEqual({ ok: true, value: "gold" });
    expect(await valuesOf(bellhaven)).toMatchObject({ deal_value: 1250.5, tier: "gold" });

    const res = await history(new Request(`http://spector.test/api/crm/history?object=client&id=${bellhaven}&property=properties.deal_value`));
    expect(res.status).toBe(200);
    const { changes } = (await res.json()) as { changes: { from: unknown; to: unknown; source: string }[] };
    expect(changes).toEqual([expect.objectContaining({ from: null, to: 1250.5, source: "app" })]);

    // Cleared, it's empty again: a property needn't be filled in.
    expect(await save("properties.tier", null, "gold")).toEqual({ ok: true, value: null });
  });

  it("refuses a value that isn't its type, saying what it takes", async () => {
    expect(await save("properties.tier", "platinum")).toEqual({ ok: false, reason: "invalid", message: "Choose Gold or Silver." });
    expect(await save("properties.deal_value", "a lot")).toEqual({ ok: false, reason: "invalid", message: "Enter an amount in dollars, like 1,250.50." });
  });

  it("refuses a property the firm doesn't have, or has archived", async () => {
    const nope = { ok: false, reason: "invalid", message: "This property can't be edited." };
    expect(await save("properties.no_such_thing", "x")).toEqual(nope);
    expect(await save("properties.Tier'); drop table public.clients; --", "x")).toEqual(nope);
    expect(await save("properties.fax", "555-0142")).toEqual({ ok: false, reason: "invalid", message: "Restore this property to change its values." });
    // A firm's property isn't another kind's.
    expect(await save("properties.court", "Superior Court")).toEqual(nope);
  });

  it("keeps a value someone saved since, and says who", async () => {
    viewer = { id: SEED.people.sam, role: "attorney" };
    expect(await save("properties.deal_value", "2000", 1250.5)).toEqual({ ok: true, value: 2000 });
    viewer = { id: SEED.people.dana, role: "owner" };
    const stale = await save("properties.deal_value", "900", 1250.5);
    expect(stale).toMatchObject({ ok: false, reason: "changed", value: 2000, by: "Sam Reyes" });
    expect((await valuesOf(bellhaven)).deal_value).toBe(2000);
  });

  it("serves the history only of a live property of that kind of record", async () => {
    const url = (property: string) => new Request(`http://spector.test/api/crm/history?object=client&id=${bellhaven}&property=${property}`);
    // Archived, one the firm doesn't have, and a matter's.
    for (const property of ["properties.fax", "properties.no_such_thing", "properties.court"]) {
      expect((await history(url(property))).status, property).toBe(400);
    }
    expect((await history(url("properties.tier"))).status).toBe(200);
  });

  it("answers for a walled record as for one that isn't there", async () => {
    viewer = { id: SEED.people.priya, role: "paralegal" };
    expect(await save("properties.court", "Superior Court", null, "matter", SEED.matters.ridgewayAcquisition)).toMatchObject({ ok: false, reason: "missing" });
    const res = await history(
      new Request(`http://spector.test/api/crm/history?object=matter&id=${SEED.matters.ridgewayAcquisition}&property=properties.court`),
    );
    expect(res.status).toBe(404);
  });
});
