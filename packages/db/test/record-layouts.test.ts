import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

// Record layouts (HubSpot's record customization): which of the firm's own properties a record's About card
// shows, in order, for each kind of record. Owners and admins save one; everyone reads it.
const OWNER = "00000000-0000-4000-8000-0000000006a1";
const ADMIN = "00000000-0000-4000-8000-0000000006a2";
const ATTY = "00000000-0000-4000-8000-0000000006a3";
const OUTSIDER = "00000000-0000-4000-8000-0000000006af"; // owner of another firm

let db: TestPg;
let firm: string;
let otherFirm: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}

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

const define = (ws: string, object: string, key: string, archived = false) =>
  db.query(
    `insert into public.property_definitions (workspace_id, object, key, label, type, archived_at)
     values ($1, $2, $3, initcap(replace($3, '_', ' ')), 'text', $4)`,
    [ws, object, key, archived ? new Date().toISOString() : null],
  );
const save = (tx: TestTx, object: string, properties: string[]) =>
  tx.query(
    `insert into public.record_layouts (workspace_id, object, properties) values ($1, $2, $3)
     on conflict (workspace_id, object) do update set properties = excluded.properties`,
    [firm, object, properties],
  );
const layoutOf = async (tx: TestTx | TestPg, object: string, ws = firm) =>
  (await tx.query<{ properties: string[] }>("select properties from public.record_layouts where workspace_id = $1 and object = $2", [ws, object])).rows[0]
    ?.properties ?? null;

beforeAll(async () => {
  db = await createTestDb();
  for (const [user, email] of [
    [OWNER, "owner@layouts.example"],
    [ADMIN, "admin@layouts.example"],
    [ATTY, "atty@layouts.example"],
    [OUTSIDER, "outsider@elsewhere.example"],
  ] as const) {
    await createUser(db, user, email);
  }
  firm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Layouts LLP', $1) returning id", [OWNER])).id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'attorney')", [firm, ADMIN, ATTY]);
  otherFirm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Elsewhere LLP', $1) returning id", [OUTSIDER])).id;
  for (const key of ["referral_source", "billing_tier", "board_seat"]) await define(firm, "client", key);
  await define(firm, "client", "fax_number", true);
  await define(firm, "matter", "court_room");
  await define(otherFirm, "client", "their_secret");
}, 60_000);

describe("record layouts", () => {
  it("an admin saves a layout, and everyone at the firm reads it back in its order", async () => {
    const saved = await asUser(db, ADMIN, async (tx) => {
      await save(tx, "client", ["billing_tier", "referral_source"]);
      const stamp = await one<{ by: string; fresh: boolean }>(
        "select updated_by as by, updated_at = now() as fresh from public.record_layouts where workspace_id = $1 and object = 'client'",
        [firm],
        tx,
      );
      // Saved again in a new order, it keeps that order.
      await save(tx, "client", ["referral_source", "billing_tier", "fax_number"]);
      return { stamp, layout: await layoutOf(tx, "client") };
    });
    expect(saved).toEqual({ stamp: { by: ADMIN, fresh: true }, layout: ["referral_source", "billing_tier", "fax_number"] });

    // Saved by the owner (as the server), read by a member and kept from another firm.
    await db.query("insert into public.record_layouts (workspace_id, object, properties) values ($1, 'client', $2)", [firm, ["board_seat", "referral_source"]]);
    expect(await asUser(db, ATTY, (tx) => layoutOf(tx, "client"))).toEqual(["board_seat", "referral_source"]);
    expect(await asUser(db, OUTSIDER, (tx) => layoutOf(tx, "client"))).toBeNull();
    await db.query("delete from public.record_layouts where workspace_id = $1", [firm]);
  });

  it("only owners and admins save one or put the default back", async () => {
    await db.query("insert into public.record_layouts (workspace_id, object, properties) values ($1, 'client', $2)", [firm, ["billing_tier"]]);
    const member = await asUser(db, ATTY, async (tx) => ({
      insert: await refused(tx, () => save(tx, "matter", ["court_room"])),
      update: (await tx.query("update public.record_layouts set properties = '{}' where workspace_id = $1", [firm])).affectedRows,
      delete: (await tx.query("delete from public.record_layouts where workspace_id = $1", [firm])).affectedRows,
    }));
    expect(member).toEqual({ insert: "42501", update: 0, delete: 0 });
    const outsider = await asUser(db, OUTSIDER, (tx) =>
      refused(tx, () => tx.query("insert into public.record_layouts (workspace_id, object, properties) values ($1, 'client', '{}')", [firm])),
    );
    expect(outsider).toBe("42501");
    expect(await asUser(db, ADMIN, async (tx) => (await tx.query("delete from public.record_layouts where workspace_id = $1", [firm])).affectedRows)).toBe(1);
    await db.query("delete from public.record_layouts where workspace_id = $1", [firm]);
  });

  it("a layout names only the firm's properties of that kind, each once; an archived one may stay", async () => {
    const got = await asUser(db, ADMIN, async (tx) => ({
      missing: await refused(tx, () => save(tx, "client", ["billing_tier", "no_such_thing"])),
      otherKind: await refused(tx, () => save(tx, "client", ["court_room"])),
      otherFirm: await refused(tx, () => save(tx, "client", ["their_secret"])),
      twice: await refused(tx, () => save(tx, "client", ["billing_tier", "billing_tier"])),
      hostile: await refused(tx, () => save(tx, "client", ["x'); drop table public.clients; --"])),
      archived: await save(tx, "client", ["fax_number", "billing_tier"]).then(() => layoutOf(tx, "client")),
    }));
    expect(got).toEqual({ missing: "23514", otherKind: "23514", otherFirm: "23514", twice: "23514", hostile: "23514", archived: ["fax_number", "billing_tier"] });
  });

  it("archived properties keep their slots past 100: only live ones are held to it, as a firm keeps no more", async () => {
    await db.query(
      `insert into public.property_definitions (workspace_id, object, key, label, type, archived_at)
       select $1, 'client', 'old_' || g, 'Old ' || g, 'text', now() from generate_series(1, 120) g`,
      [firm],
    );
    try {
      const keys = ["billing_tier", ...Array.from({ length: 120 }, (_, i) => `old_${i + 1}`), "board_seat"];
      const saved = await asUser(db, ADMIN, async (tx) => {
        await save(tx, "client", keys);
        return layoutOf(tx, "client");
      });
      expect(saved).toEqual(keys);
    } finally {
      await db.query("delete from public.record_layouts where workspace_id = $1", [firm]);
      await db.query("delete from public.property_definitions where workspace_id = $1 and key like 'old_%'", [firm]);
    }
  });

  it("a write into another firm's layout is refused before its properties are read", async () => {
    const got = await asUser(db, ADMIN, async (tx) => ({
      theirs: await refused(tx, () =>
        tx.query("insert into public.record_layouts (workspace_id, object, properties) values ($1, 'client', $2)", [otherFirm, ["their_secret"]]),
      ),
      unknown: await refused(tx, () =>
        tx.query("insert into public.record_layouts (workspace_id, object, properties) values ($1, 'client', $2)", [otherFirm, ["no_such_thing"]]),
      ),
    }));
    expect(got).toEqual({ theirs: "42501", unknown: "42501" });
  });

  it("a changed layout is a line in the audit log; saving it unchanged isn't", async () => {
    const lines = await asUser(db, ADMIN, async (tx) => {
      const read = async () =>
        (
          await tx.query<{ action: string; summary: string; details: Record<string, unknown> }>(
            "select action, summary, detail as details from public.audit_events where workspace_id = $1 and action = 'layout.changed' order by id",
            [firm],
          )
        ).rows;
      // The earlier tests' saves have their own lines.
      const before = (await read()).length;
      await save(tx, "client", ["billing_tier"]);
      await save(tx, "client", ["billing_tier"]);
      await save(tx, "client", ["referral_source", "billing_tier"]);
      await tx.query("delete from public.record_layouts where workspace_id = $1 and object = 'client'", [firm]);
      return (await read()).slice(before);
    });
    expect(lines.map((l) => l.summary)).toEqual([
      "Changed the client record layout",
      "Changed the client record layout",
      "Put back the default client record layout",
    ]);
    expect(lines[1]!.details).toMatchObject({ object: "client", from: ["billing_tier"], to: ["referral_source", "billing_tier"] });
  });
});
