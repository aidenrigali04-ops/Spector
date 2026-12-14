import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseClientQuery, parseMatterQuery, parsePersonQuery } from "@spector/core";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Sorting by a firm's own property (Task 47), against a local Postgres on disk with the seeded firm (Marrow & Lisle
 * LLP), signed in as Dana, its owner. The live property decides how its values sort; empty ones sort last either way.
 */

let db: SpectorDb | null = null;

vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: SEED.people.dana, role: "owner", firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));

const { listClients } = await import("@/server/crm/clients");
const { listPeople } = await import("@/server/crm/people");
const { listMatters } = await import("@/server/crm/matters");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
const { dana, sam, priya } = SEED.people;
const { bellhaven } = SEED.clients;
const { contractDispute, ridgewayAcquisition } = SEED.matters;
let dir: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const define = (object: string, key: string, type: string, options: { value: string; label: string }[] = []) =>
  q("insert into public.property_definitions (workspace_id, object, key, label, type, options) values ($1, $2, $3, $4, $5, $6)", [
    SEED.firmId,
    object,
    key,
    key,
    type,
    JSON.stringify(options),
  ]);
const client = (name: string, properties: Record<string, unknown>) =>
  q("insert into public.clients (workspace_id, kind, name, created_by, properties) values ($1, 'organization', $2, $3, $4)", [
    SEED.firmId,
    name,
    dana,
    JSON.stringify(properties),
  ]);
const clientNames = async (sort: string) => (await listClients(parseClientQuery(new URLSearchParams({ sort })))).rows.map((r) => r.name);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-custom-sort-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await define("client", "region", "text");
  await define("client", "headcount", "number");
  await define("client", "fee_cap", "money");
  await define("client", "signed_on", "date");
  await define("client", "tier", "choice", [
    { value: "gold", label: "Gold" },
    { value: "silver", label: "Silver" },
    { value: "bronze", label: "Bronze" },
  ]);
  await define("client", "partner", "person");
  await define("client", "old_code", "text");
  // Bellhaven and Ridgeway are the seed's, with no values of these.
  await client("Alder Holdings LLC", { region: "Östergötland", headcount: 12, fee_cap: 1000.5, signed_on: "2026-01-05", tier: "bronze", partner: sam, old_code: "b" });
  await client("Birch Partners", { region: "Midwest", headcount: 3, fee_cap: 99.99, signed_on: "2025-12-31", tier: "gold", partner: priya, old_code: "a" });
  await client("Cedar Group", { region: "northeast", headcount: 250, signed_on: "2026-03-01", tier: "silver", partner: dana });
  await q("update public.property_definitions set archived_at = now() where workspace_id = $1 and key = 'old_code'", [SEED.firmId]);

  await define("person", "rank", "number");
  await q(
    `insert into public.people (workspace_id, client_id, first_name, last_name, created_by, properties)
     values ($1, $2, 'Lena', 'Aster', $3, '{"rank": 2}'), ($1, $2, 'Omar', 'Brook', $3, '{"rank": 9}')`,
    [SEED.firmId, bellhaven, dana],
  );
  await define("matter", "court", "text");
  await q("update public.matters set properties = '{\"court\": \"SDNY\"}' where id = $1", [ridgewayAcquisition]);
  await q("update public.matters set properties = '{\"court\": \"EDNY\"}' where id = $1", [contractDispute]);
}, 60_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("sorting by a firm's own property", () => {
  it("sorts text folded, as names sort, with empty values last either way", async () => {
    expect(await clientNames("properties.region")).toEqual(["Birch Partners", "Cedar Group", "Alder Holdings LLC", "Bellhaven Marine Supply Inc.", "Ridgeway Holdings LLC"]);
    expect(await clientNames("-properties.region")).toEqual(["Alder Holdings LLC", "Cedar Group", "Birch Partners", "Bellhaven Marine Supply Inc.", "Ridgeway Holdings LLC"]);
  });

  it("sorts numbers, money and dates by value", async () => {
    expect(await clientNames("properties.headcount")).toEqual(["Birch Partners", "Alder Holdings LLC", "Cedar Group", "Bellhaven Marine Supply Inc.", "Ridgeway Holdings LLC"]);
    expect(await clientNames("-properties.fee_cap")).toEqual(["Alder Holdings LLC", "Birch Partners", "Bellhaven Marine Supply Inc.", "Cedar Group", "Ridgeway Holdings LLC"]);
    expect(await clientNames("-properties.signed_on")).toEqual(["Cedar Group", "Alder Holdings LLC", "Birch Partners", "Bellhaven Marine Supply Inc.", "Ridgeway Holdings LLC"]);
  });

  it("sorts a choice in its options' order, and a person by their name", async () => {
    expect(await clientNames("properties.tier")).toEqual(["Birch Partners", "Cedar Group", "Alder Holdings LLC", "Bellhaven Marine Supply Inc.", "Ridgeway Holdings LLC"]);
    // Dana Okafor, Priya Natarajan, Sam Reyes.
    expect(await clientNames("properties.partner")).toEqual(["Cedar Group", "Birch Partners", "Alder Holdings LLC", "Bellhaven Marine Supply Inc.", "Ridgeway Holdings LLC"]);
  });

  it("breaks ties with a second sort", async () => {
    expect(await clientNames("properties.signed_on,-name")).toEqual(["Birch Partners", "Alder Holdings LLC", "Cedar Group", "Ridgeway Holdings LLC", "Bellhaven Marine Supply Inc."]);
  });

  it("sorts nothing by an archived property, or by one the firm doesn't have", async () => {
    const byName = await clientNames("name");
    expect(await clientNames("properties.old_code")).toEqual(byName);
    expect(await clientNames("-properties.no_such_thing")).toEqual(byName);
  });

  it("sorts people and matters by their own properties too", async () => {
    const people = await listPeople(parsePersonQuery(new URLSearchParams({ sort: "-properties.rank" })));
    expect(people.rows.slice(0, 2).map((r) => r.name)).toEqual(["Omar Brook", "Lena Aster"]);
    const matters = await listMatters(parseMatterQuery(new URLSearchParams({ sort: "properties.court" })));
    expect(matters.rows.map((r) => r.id).slice(0, 2)).toEqual([contractDispute, ridgewayAcquisition]);
  });
});
