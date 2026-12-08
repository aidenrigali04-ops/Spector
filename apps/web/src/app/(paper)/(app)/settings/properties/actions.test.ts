import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Settings, Properties, as its actions run: against a local Postgres on disk with the seeded firm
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

const actions = await import("./actions");
const { firmProperties } = await import("@/server/crm/custom-properties");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../../supabase/migrations/", import.meta.url));
const { bellhaven, ridgeway } = SEED.clients;
let dir: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const valuesOf = async (client: string) => (await q<{ p: Record<string, unknown> }>("select properties as p from public.clients where id = $1", [client]))[0]!.p;
const audited = async () =>
  (await q<{ action: string; summary: string }>("select action, summary from public.audit_events where workspace_id = $1 and action like 'property.%' order by id", [SEED.firmId])).map(
    (a) => `${a.action}: ${a.summary}`,
  );
const as = (id: string, role: string) => {
  viewer = { id, role };
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-properties-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 60_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => as(SEED.people.dana, "owner"));

const TIERS = [{ label: "Gold" }, { label: "Silver" }];

async function made(input: Parameters<typeof actions.createProperty>[0]) {
  const out = await actions.createProperty(input);
  if (!out.ok) throw new Error(out.message);
  return out.property;
}

describe("making a property", () => {
  it("makes it from a label and a type, keyed from the label, in the audit log, and listed for its kind of record", async () => {
    const tier = await made({ object: "client", label: " Tier ", type: "choice", options: TIERS, group: "", description: "How the firm ranks the client." });
    expect(tier).toMatchObject({
      object: "client",
      key: "tier",
      label: "Tier",
      type: "choice",
      options: [
        { value: "gold", label: "Gold" },
        { value: "silver", label: "Silver" },
      ],
      group: "Custom properties",
      description: "How the firm ranks the client.",
      archived: false,
    });
    const deal = await made({ object: "matter", label: "Deal value", type: "money", group: "Deal" });
    expect(deal).toMatchObject({ key: "deal_value", type: "money", options: [], group: "Deal", description: null });

    expect((await firmProperties("client")).map((p) => p.key)).toEqual(["tier"]);
    expect((await firmProperties("matter")).map((p) => p.key)).toEqual(["deal_value"]);
    expect(await audited()).toEqual(["property.created: Created the client property Tier", "property.created: Created the matter property Deal value"]);
  });

  it("refuses a second property of the same name, and options listed twice", async () => {
    await expect(actions.createProperty({ object: "client", label: "tier", type: "text" })).resolves.toEqual({
      ok: false,
      reason: "taken",
      message: "There's already a client property called tier.",
    });
    await expect(actions.createProperty({ object: "client", label: "Region", type: "choice", options: [{ label: "East" }, { label: "east" }] })).resolves.toEqual({
      ok: false,
      reason: "invalid",
      message: "East is listed twice.",
    });
    await expect(actions.createProperty({ object: "client", label: " ", type: "text" })).resolves.toMatchObject({ ok: false, reason: "invalid" });
  });

  it("is for owners and admins: anyone else is refused, and nothing changes", async () => {
    const [tier] = await firmProperties("client");
    as(SEED.people.sam, "attorney");
    const refused = { ok: false, reason: "forbidden", message: "Only owners and admins change the firm's properties." };
    await expect(actions.createProperty({ object: "client", label: "Referral", type: "text" })).resolves.toEqual(refused);
    await expect(actions.updateProperty({ id: tier!.id, seen: tier!.updatedAt, label: "Rank" })).resolves.toEqual(refused);
    await expect(actions.archiveProperty({ id: tier!.id })).resolves.toEqual(refused);
    as(SEED.people.dana, "owner");
    expect((await firmProperties("client")).map((p) => [p.label, p.archived])).toEqual([["Tier", false]]);
  });
});

describe("changing a property", () => {
  it("renames it and its options, and the records holding an option keep it", async () => {
    await q("update public.clients set properties = properties || '{\"tier\": \"gold\"}' where id = $1", [bellhaven]);
    const [tier] = await firmProperties("client");
    const out = await actions.updateProperty({
      id: tier!.id,
      seen: tier!.updatedAt,
      label: "Client tier",
      options: [{ label: "Platinum", value: "gold" }, { label: "Silver", value: "silver" }, { label: "Bronze" }],
      group: "Relationship",
      description: "",
    });
    expect(out).toMatchObject({
      ok: true,
      property: {
        label: "Client tier",
        options: [
          { value: "gold", label: "Platinum" },
          { value: "silver", label: "Silver" },
          { value: "bronze", label: "Bronze" },
        ],
        group: "Relationship",
        description: null,
      },
    });
    expect(await valuesOf(bellhaven)).toEqual({ tier: "gold" });
    expect((await audited()).at(-1)).toBe("property.changed: Changed the client property Client tier");
  });

  it("archives an option rather than removing it: the record holding it keeps it, and restoring it is the undo", async () => {
    const [tier] = await firmProperties("client");
    const archived = await actions.updateProperty({
      id: tier!.id,
      seen: tier!.updatedAt,
      options: [{ label: "Platinum", value: "gold", archived: true }, { label: "Silver", value: "silver" }, { label: "Bronze", value: "bronze" }],
    });
    expect(archived).toMatchObject({ ok: true, property: { options: [{ value: "gold", label: "Platinum", archived: true }, { value: "silver" }, { value: "bronze" }] } });
    expect(await valuesOf(bellhaven)).toEqual({ tier: "gold" });
    // Taking one away, whoever holds it, is refused before the database is asked.
    const [now] = await firmProperties("client");
    await expect(
      actions.updateProperty({ id: now!.id, seen: now!.updatedAt, options: [{ label: "Platinum", value: "gold", archived: true }, { label: "Silver", value: "silver" }] }),
    ).resolves.toEqual({ ok: false, reason: "invalid", message: "Archive the option Bronze instead of removing it." });
    await expect(
      actions.updateProperty({
        id: now!.id,
        seen: now!.updatedAt,
        options: [{ label: "Platinum", value: "gold" }, { label: "Silver", value: "silver" }, { label: "Bronze", value: "bronze" }],
      }),
    ).resolves.toMatchObject({ ok: true, property: { options: [{ value: "gold", label: "Platinum" }, { value: "silver" }, { value: "bronze" }] } });
  });

  it("won't name a group as Spector's own section", async () => {
    const taken = { ok: false, reason: "invalid", message: "Client information is Spector's own section. Name the group something else." };
    await expect(actions.createProperty({ object: "client", label: "Fax", type: "text", group: "Client information" })).resolves.toEqual(taken);
    const [tier] = await firmProperties("client");
    await expect(actions.updateProperty({ id: tier!.id, seen: tier!.updatedAt, group: "client information" })).resolves.toEqual(taken);
    // Another kind's section name is just a name here.
    await expect(made({ object: "matter", label: "Venue", type: "text", group: "Client information" })).resolves.toMatchObject({ group: "Client information" });
  });

  it("refuses an edit made to what someone else has since changed, saying who", async () => {
    await q("update public.workspace_members set role = 'admin' where workspace_id = $1 and user_id = $2", [SEED.firmId, SEED.people.sam]);
    const [opened] = await firmProperties("client");
    as(SEED.people.sam, "admin");
    await expect(actions.updateProperty({ id: opened!.id, seen: opened!.updatedAt, label: "Relationship tier" })).resolves.toMatchObject({ ok: true });
    as(SEED.people.dana, "owner");
    await expect(actions.updateProperty({ id: opened!.id, seen: opened!.updatedAt, label: "Tier" })).resolves.toEqual({
      ok: false,
      reason: "changed",
      by: "Sam Reyes",
      message: "Sam Reyes changed this property after you opened it, so your change wasn't saved. Open it again to see theirs.",
    });
    expect((await firmProperties("client"))[0]!.label).toBe("Relationship tier");
    await q("update public.workspace_members set role = 'attorney' where workspace_id = $1 and user_id = $2", [SEED.firmId, SEED.people.sam]);
  });
});

describe("archiving a property", () => {
  it("hides it and keeps its values on the records; restoring it brings them back unchanged", async () => {
    const [tier] = await firmProperties("client");
    await q("update public.clients set properties = properties || '{\"tier\": \"silver\"}' where id = $1", [ridgeway]);
    await expect(actions.archiveProperty({ id: tier!.id })).resolves.toMatchObject({ ok: true, property: { archived: true } });
    // Archiving twice (a double click, a second tab) is still archived.
    await expect(actions.archiveProperty({ id: tier!.id })).resolves.toMatchObject({ ok: true, property: { archived: true } });
    expect(await valuesOf(bellhaven)).toEqual({ tier: "gold" });
    expect(await valuesOf(ridgeway)).toEqual({ tier: "silver" });

    await expect(actions.restoreProperty({ id: tier!.id })).resolves.toMatchObject({ ok: true, property: { archived: false, label: "Relationship tier" } });
    expect(await valuesOf(ridgeway)).toEqual({ tier: "silver" });
    expect((await audited()).slice(-2)).toEqual([
      "property.archived: Archived the client property Relationship tier",
      "property.restored: Restored the client property Relationship tier",
    ]);
  });

  it("keeps its key while archived, frees its name, and isn't restored over a property that took the name", async () => {
    const [tier] = await firmProperties("client");
    await actions.archiveProperty({ id: tier!.id });
    expect((await made({ object: "client", label: "Tier", type: "text" })).key).toBe("tier_2");
    await made({ object: "client", label: "Relationship tier", type: "text" });
    await expect(actions.restoreProperty({ id: tier!.id })).resolves.toEqual({
      ok: false,
      reason: "taken",
      message: "There's already a client property called Relationship tier. Rename it, then restore this one.",
    });
    expect((await firmProperties("client")).filter((p) => p.archived).map((p) => p.key)).toEqual(["tier"]);
  });
});
