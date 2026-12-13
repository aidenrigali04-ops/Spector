import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

// Bulk Edit on a firm's own property (Task 29b): bulk_update and bulk_revert take `properties.<key>`, set only
// that key, keep each change's history, and are held to the property as any write is.
const OWNER = "00000000-0000-4000-8000-0000000006a1";
const ATTY = "00000000-0000-4000-8000-0000000006a2"; // attorney, leads the walled matter
const OTHER = "00000000-0000-4000-8000-0000000006a3"; // attorney, not on the walled matter's team
const OUTSIDER = "00000000-0000-4000-8000-0000000006af"; // owner of another firm

let db: TestPg;
let firm: string;
let acme: string;
let birch: string;
let cobalt: string;
let walled: string;
let theirs: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;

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

const define = (ws: string, object: string, key: string, label: string, type: string, options: { value: string; label: string }[] = []) =>
  db.query("insert into public.property_definitions (workspace_id, object, key, label, type, options) values ($1, $2, $3, $4, $5, $6)", [
    ws,
    object,
    key,
    label,
    type,
    JSON.stringify(options),
  ]);

const oneIn = <T,>(tx: TestTx, sql: string, params: unknown[]) => one<T>(sql, params, tx);

type Changed = { changed: { id: string; before: unknown }[]; unchanged: number };
const bulk = async (tx: TestTx, object: string, ids: string[], property: string, value: unknown) =>
  (await oneIn<{ r: Changed }>(tx, "select public.bulk_update($1, $2::uuid[], $3, $4::jsonb) as r", [object, ids, property, JSON.stringify(value)])).r;
const valuesOf = async (tx: TestTx | TestPg, table: string, record: string) =>
  (await one<{ p: Record<string, unknown> }>(`select properties as p from public.${table} where id = $1`, [record], tx)).p;

beforeAll(async () => {
  db = await createTestDb();
  for (const [user, email] of [
    [OWNER, "owner@bulkprops.example"],
    [ATTY, "atty@bulkprops.example"],
    [OTHER, "other@bulkprops.example"],
    [OUTSIDER, "outsider@elsewhere.example"],
  ] as const) {
    await createUser(db, user, email);
  }
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Bulk Props LLP', $1) returning id", [OWNER]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney')", [firm, ATTY, OTHER]);
  const otherFirm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Elsewhere PLLC', $1) returning id", [OUTSIDER]);
  const client = (ws: string, name: string, by: string) =>
    id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', $2, $3) returning id", [ws, name, by]);
  acme = await client(firm, "Acme Corp", OWNER);
  birch = await client(firm, "Birch Partners", OWNER);
  cobalt = await client(firm, "Cobalt Labs", OWNER);
  theirs = await client(otherFirm, "Their Client", OUTSIDER);
  walled = await id("insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, 'Quiet acquisition', 'walled', $3) returning id", [
    firm,
    cobalt,
    ATTY,
  ]);
  const tiers = [
    { value: "gold", label: "Gold" },
    { value: "silver", label: "Silver" },
  ];
  await define(firm, "client", "tier", "Tier", "choice", tiers);
  await define(firm, "client", "seats", "Seats", "number");
  await define(firm, "client", "legacy_code", "Legacy code", "text");
  await define(firm, "client", "partner", "Partner", "person");
  await define(firm, "matter", "deal_value", "Deal value", "money");
  await define(otherFirm, "client", "tier", "Tier", "choice", tiers);
  await db.query("update public.clients set properties = $2::jsonb where id = $1", [acme, JSON.stringify({ seats: 3 })]);
  await db.query("update public.clients set properties = $2::jsonb where id = $1", [birch, JSON.stringify({ tier: "silver", legacy_code: "B-7" })]);
  await db.query("update public.property_definitions set archived_at = now() where workspace_id = $1 and key = 'legacy_code'", [firm]);
}, 60_000);

describe("bulk Edit on a firm's own property", () => {
  it("sets that key on each record, leaves their other properties, and keeps each change's history", async () => {
    await asUser(db, ATTY, async (tx) => {
      const got = await bulk(tx, "client", [acme, birch, cobalt], "properties.tier", "gold");
      expect(got.unchanged).toBe(0);
      expect(new Map(got.changed.map((c) => [c.id, c.before]))).toEqual(
        new Map<string, unknown>([
          [acme, null],
          [birch, "silver"],
          [cobalt, null],
        ]),
      );
      expect(await valuesOf(tx, "clients", acme)).toEqual({ seats: 3, tier: "gold" });
      // An archived property's value stays, untouched, beside the new one.
      expect(await valuesOf(tx, "clients", birch)).toEqual({ tier: "gold", legacy_code: "B-7" });
      const history = await tx.query<{ record_id: string; old_value: unknown; new_value: unknown; changed_by: string }>(
        "select record_id, old_value, new_value, changed_by from public.property_changes where property = 'properties.tier' and record_id = any($1::uuid[]) and changed_by = $2 order by record_id",
        [[acme, birch], ATTY],
      );
      expect(new Map(history.rows.map((h) => [h.record_id, [h.old_value, h.new_value]]))).toEqual(
        new Map([
          [acme, [null, "gold"]],
          [birch, ["silver", "gold"]],
        ]),
      );

      // Again: each record already holds it, so nothing changes and nothing is added to the history.
      const again = await bulk(tx, "client", [acme, birch, cobalt], "properties.tier", "gold");
      expect(again).toEqual({ changed: [], unchanged: 3 });
    });
  });

  it("an empty value takes the key away", async () => {
    await asUser(db, ATTY, async (tx) => {
      const got = await bulk(tx, "client", [acme, birch], "properties.seats", null);
      expect(got.changed).toEqual([{ id: acme, before: 3 }]);
      expect(got.unchanged).toBe(1);
      expect(await valuesOf(tx, "clients", acme)).toEqual({});
    });
  });

  it("refuses a value that isn't its type, an archived property, one the kind doesn't have, and a key that isn't one", async () => {
    await asUser(db, ATTY, async (tx) => {
      const codes = [
        await refused(tx, () => bulk(tx, "client", [acme], "properties.tier", "platinum")),
        await refused(tx, () => bulk(tx, "client", [acme], "properties.seats", "many")),
        await refused(tx, () => bulk(tx, "client", [acme], "properties.legacy_code", "A-1")),
        await refused(tx, () => bulk(tx, "client", [acme], "properties.deal_value", 10)),
        await refused(tx, () => bulk(tx, "client", [acme], "properties.Tier", "gold")),
        await refused(tx, () => bulk(tx, "client", [acme], "properties.x') or true --", "gold")),
        await refused(tx, () => bulk(tx, "client", [acme], "properties", { tier: "gold" })),
      ];
      expect(codes).toEqual(["23514", "23514", "23514", "23514", "22023", "22023", "22023"]);
      expect(await valuesOf(tx, "clients", acme)).toEqual({ seats: 3 });
    });
  });

  it("Undo puts back what each record held, unless someone has changed it since", async () => {
    await asUser(db, ATTY, async (tx) => {
      const got = await bulk(tx, "client", [acme, birch], "properties.tier", "gold");
      // Someone else changes Birch afterwards: their change stands.
      await tx.query("update public.clients set properties = properties || '{\"tier\": \"silver\"}'::jsonb where id = $1", [birch]);
      const undone = await oneIn<{ r: { reverted: number; skipped: number } }>(
        tx,
        "select public.bulk_revert('client', 'properties.tier', '\"gold\"'::jsonb, $1::jsonb) as r",
        [JSON.stringify(got.changed)],
      );
      expect(undone.r).toEqual({ reverted: 1, skipped: 1, kept: 0 });
      // Acme held nothing: Undo takes the key away again.
      expect(await valuesOf(tx, "clients", acme)).toEqual({ seats: 3 });
      expect((await valuesOf(tx, "clients", birch)).tier).toBe("silver");
    });
  });

  it("Undo keeps a record whose earlier person has left the firm, and puts back the others", async () => {
    await asUser(db, OWNER, async (tx) => {
      await tx.query("update public.clients set properties = properties || $2::jsonb where id = $1", [acme, JSON.stringify({ partner: OTHER })]);
      await tx.query("update public.clients set properties = properties || $2::jsonb where id = $1", [birch, JSON.stringify({ partner: ATTY })]);
      const got = await bulk(tx, "client", [acme, birch], "properties.partner", OWNER);
      // Other leaves the firm. Acme still names them; nothing scans records when someone leaves.
      await tx.query("reset role");
      await tx.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, OTHER]);
      await tx.query("set local role authenticated");
      const undone = await oneIn<{ r: { reverted: number; skipped: number; kept: number } }>(
        tx,
        "select public.bulk_revert('client', 'properties.partner', $1::jsonb, $2::jsonb) as r",
        [JSON.stringify(OWNER), JSON.stringify(got.changed)],
      );
      expect(undone.r).toEqual({ reverted: 1, skipped: 0, kept: 1 });
      expect((await valuesOf(tx, "clients", acme)).partner).toBe(OWNER);
      expect((await valuesOf(tx, "clients", birch)).partner).toBe(ATTY);
    });
  });

  it("changes only what the person could change one at a time: not a walled matter they're off, nor another firm's", async () => {
    await asUser(db, OTHER, async (tx) => {
      expect(await bulk(tx, "matter", [walled], "properties.deal_value", 5000)).toEqual({ changed: [], unchanged: 1 });
      expect(await bulk(tx, "client", [theirs], "properties.tier", "gold")).toEqual({ changed: [], unchanged: 1 });
    });
    await asUser(db, ATTY, async (tx) => {
      expect((await bulk(tx, "matter", [walled], "properties.deal_value", 5000)).changed).toEqual([{ id: walled, before: null }]);
    });
    expect(await valuesOf(db, "clients", theirs)).toEqual({});
  });
});
