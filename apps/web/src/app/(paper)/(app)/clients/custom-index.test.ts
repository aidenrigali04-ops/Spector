import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { clientQueryToParams, parseClientQuery, parseMatterQuery, type ClientQuery } from "@spector/core";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A firm's own properties in the index (Task 29b): columns, filters, bulk Edit with Undo, and export, against a
 * local Postgres on disk with the seeded firm (Marrow & Lisle LLP), signed in as Dana, its owner, unless a test
 * signs in as someone else.
 */

let db: SpectorDb | null = null;
let viewer: { id: string; role: string } = { id: SEED.people.dana, role: "owner" };

vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: viewer.id, role: viewer.role, firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));

const { listClients } = await import("@/server/crm/clients");
const { listMatters } = await import("@/server/crm/matters");
const { exportRecords } = await import("@/server/crm/export");
const { bulkUpdate, bulkRevert } = await import("./bulk-actions");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, ridgewayAcquisition } = SEED.matters;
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
const setValues = (table: string, id: string, values: Record<string, unknown>) =>
  q(`update public.${table} set properties = properties || $2::jsonb where id = $1`, [id, JSON.stringify(values)]);
const clients = (params: Record<string, string>): ClientQuery => parseClientQuery(new URLSearchParams(params));
const more = (...conditions: unknown[]) => JSON.stringify(conditions);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-custom-index-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await define("client", "tier", "Tier", "choice", [
    { value: "gold", label: "Gold" },
    { value: "silver", label: "Silver" },
    { value: "bronze", label: "Bronze" },
  ]);
  await define("client", "deal_value", "Deal value", "money");
  await define("client", "fax", "Fax", "text");
  await define("matter", "court", "Court", "text");
  await setValues("clients", bellhaven, { tier: "gold", deal_value: 1250.5, fax: "555-0100" });
  await setValues("clients", ridgeway, { tier: "silver" });
  await setValues("matters", contractDispute, { court: "EDNY" });
  await setValues("matters", ridgewayAcquisition, { court: "SDNY" });
  await q("update public.property_definitions set archived_at = now() where workspace_id = $1 and key = 'fax'", [SEED.firmId]);
}, 60_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  viewer = { id: SEED.people.dana, role: "owner" };
});

describe("a firm's own property as a column", () => {
  it("reads the live properties the table shows, and nothing else of a record's own values", async () => {
    const { rows } = await listClients(clients({ cols: "status,properties.tier,properties.fax" }));
    expect(rows.find((r) => r.id === bellhaven)?.custom).toEqual({ tier: "gold" });
    expect(rows.find((r) => r.id === ridgeway)?.custom).toEqual({ tier: "silver" });
    // The plain index shows none of them, and reads none.
    const plain = await listClients(clients({}));
    expect(plain.rows.every((r) => Object.keys(r.custom).length === 0)).toBe(true);
    // An archived property's values are in no response, even when the address names its column.
    expect(JSON.stringify(rows)).not.toContain("555-0100");
  });

  it("shows a walled matter's values only to those on it", async () => {
    const query = parseMatterQuery(new URLSearchParams({ cols: "client,properties.court" }));
    const dana = await listMatters(query);
    expect(dana.rows.find((r) => r.id === ridgewayAcquisition)?.custom).toEqual({ court: "SDNY" });
    viewer = { id: SEED.people.priya, role: "paralegal" };
    const priya = await listMatters(query);
    expect(priya.rows.map((r) => r.id)).not.toContain(ridgewayAcquisition);
    expect(priya.rows.find((r) => r.id === contractDispute)?.custom).toEqual({ court: "EDNY" });
    expect(JSON.stringify(priya.rows)).not.toContain("SDNY");
  });
});

describe("filtering on a firm's own property", () => {
  it("narrows the list as its type allows", async () => {
    const silver = await listClients(clients({ more: more(["properties.tier", "any", ["silver"]]) }));
    expect(silver.rows.map((r) => r.id)).toEqual([ridgeway]);
    const big = await listClients(clients({ more: more(["properties.deal_value", "gt", 1000]) }));
    expect(big.rows.map((r) => r.id)).toEqual([bellhaven]);
    const grouped = await listClients(clients({ adv: JSON.stringify([[["properties.tier", "any", ["gold"]]], [["properties.tier", "any", ["silver"]]]]) }));
    expect(grouped.total).toBe(2);
  });

  it("narrows nothing on an archived property, or one the firm doesn't have", async () => {
    const all = (await listClients(clients({}))).total;
    expect((await listClients(clients({ more: more(["properties.fax", "known"]) }))).total).toBe(all);
    expect((await listClients(clients({ more: more(["properties.nothing_here", "known"]) }))).total).toBe(all);
  });
});

describe("bulk Edit on a firm's own property", () => {
  it("sets it on the selection, and Undo puts back what each held", async () => {
    const done = await bulkUpdate({ object: "client", target: { ids: [bellhaven, ridgeway] }, property: "properties.tier", value: "silver" });
    expect(done).toEqual({ ok: true, changed: 1, unchanged: 1, skipped: 0, undo: [{ before: "gold", ids: [bellhaven] }] });
    expect(await valuesOf(bellhaven)).toMatchObject({ tier: "silver", deal_value: 1250.5, fax: "555-0100" });
    if (!done.ok) return;
    expect(await bulkRevert({ object: "client", property: "properties.tier", value: "silver", undo: done.undo })).toEqual({ ok: true, count: 1, skipped: 0 });
    expect((await valuesOf(bellhaven)).tier).toBe("gold");
  });

  it("sets it on all the records a filter matches", async () => {
    const params = clientQueryToParams(clients({ more: more(["properties.tier", "any", ["silver"]]) })).toString();
    const done = await bulkUpdate({ object: "client", target: { params, expected: 1 }, property: "properties.deal_value", value: "$900" });
    expect(done).toMatchObject({ ok: true, changed: 1 });
    expect((await valuesOf(ridgeway)).deal_value).toBe(900);
    if (done.ok) await bulkRevert({ object: "client", property: "properties.deal_value", value: 900, undo: done.undo });
    expect(await valuesOf(ridgeway)).toEqual({ tier: "silver" });
  });

  it("refuses a value that isn't its type, an archived property, and one the firm doesn't have", async () => {
    const target = { ids: [bellhaven] };
    expect(await bulkUpdate({ object: "client", target, property: "properties.tier", value: "platinum" })).toEqual({
      ok: false,
      message: "Choose Gold, Silver or Bronze.",
    });
    expect(await bulkUpdate({ object: "client", target, property: "properties.fax", value: "555-0101" })).toEqual({
      ok: false,
      message: "That property isn't in use anymore. Reload to see the firm's properties.",
    });
    expect(await bulkUpdate({ object: "client", target, property: "properties.nothing_here", value: "x" })).toEqual({
      ok: false,
      message: "That property isn't in use anymore. Reload to see the firm's properties.",
    });
    expect(await valuesOf(bellhaven)).toMatchObject({ tier: "gold", fax: "555-0100" });
  });

  it("Undo leaves a record whose option was archived since as it is, and says it wasn't put back", async () => {
    const done = await bulkUpdate({ object: "client", target: { ids: [bellhaven] }, property: "properties.tier", value: "bronze" });
    expect(done.ok).toBe(true);
    await q(
      `update public.property_definitions set options = '[{"value":"gold","label":"Gold","archived":true},{"value":"silver","label":"Silver"},{"value":"bronze","label":"Bronze"}]'::jsonb
       where workspace_id = $1 and key = 'tier'`,
      [SEED.firmId],
    );
    if (!done.ok) return;
    expect(await bulkRevert({ object: "client", property: "properties.tier", value: "bronze", undo: done.undo })).toEqual({ ok: true, count: 0, skipped: 1 });
    expect((await valuesOf(bellhaven)).tier).toBe("bronze");
    await q(
      `update public.property_definitions set options = '[{"value":"gold","label":"Gold"},{"value":"silver","label":"Silver"},{"value":"bronze","label":"Bronze"}]'::jsonb
       where workspace_id = $1 and key = 'tier'`,
      [SEED.firmId],
    );
    await setValues("clients", bellhaven, { tier: "gold" });
  });
});

describe("export", () => {
  it("writes the custom columns shown, as the table shows them, and never an archived property's", async () => {
    const params = clientQueryToParams(clients({ cols: "status,properties.tier,properties.deal_value,properties.fax" })).toString();
    const got = await exportRecords("client", params, [bellhaven]);
    if (!got.ok) throw new Error(got.reason);
    expect(got.sheet.header).toEqual(["Name", "Status", "Tier", "Deal value"]);
    expect(got.sheet.rows[0]?.slice(2)).toEqual(["Gold", 1250.5]);
  });
});
