import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

// A firm's own properties on clients, people and matters (HubSpot's custom properties): who makes them,
// what the database holds each value to, archiving, and edits with history.
const OWNER = "00000000-0000-4000-8000-0000000005a1";
const ADMIN = "00000000-0000-4000-8000-0000000005a2";
const ATTY = "00000000-0000-4000-8000-0000000005a3"; // attorney, leads the walled matter
const OTHER = "00000000-0000-4000-8000-0000000005a4"; // attorney, not on the walled matter's team
const OUTSIDER = "00000000-0000-4000-8000-0000000005af"; // owner of another firm

let db: TestPg;
let firm: string;
let otherFirm: string;
let acme: string;
let walled: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;

async function refused(tx: TestTx, write: () => Promise<unknown>): Promise<{ code?: string; message: string }> {
  await tx.query("savepoint refused");
  try {
    await write();
  } catch (err) {
    await tx.query("rollback to savepoint refused");
    return err as { code?: string; message: string };
  }
  await tx.query("release savepoint refused");
  throw new Error("The write went through");
}
const codes = async (tx: TestTx, writes: (() => Promise<unknown>)[]) => {
  const out: (string | undefined)[] = [];
  for (const write of writes) out.push((await refused(tx, write)).code);
  return out;
};

interface Def {
  object?: string;
  key: string;
  label: string;
  type: string;
  options?: { value: string; label: string }[];
  group_name?: string;
}
const define = (tx: TestTx | TestPg, ws: string, d: Def) =>
  id(
    "insert into public.property_definitions (workspace_id, object, key, label, type, options, group_name) values ($1, $2, $3, $4, $5, $6, $7) returning id",
    [ws, d.object ?? "client", d.key, d.label, d.type, JSON.stringify(d.options ?? []), d.group_name ?? "Custom properties"],
    tx,
  );
const TIERS = [
  { value: "gold", label: "Gold" },
  { value: "silver", label: "Silver" },
];
/** A client's custom values, written as a member writes them. */
const setValues = (tx: TestTx, client: string, values: Record<string, unknown>) =>
  tx.query("update public.clients set properties = properties || $2::jsonb where id = $1", [client, JSON.stringify(values)]);
const valuesOf = async (tx: TestTx | TestPg, client: string) =>
  (await one<{ p: Record<string, unknown> }>("select properties as p from public.clients where id = $1", [client], tx)).p;

beforeAll(async () => {
  db = await createTestDb();
  for (const [user, email] of [
    [OWNER, "owner@props.example"],
    [ADMIN, "admin@props.example"],
    [ATTY, "atty@props.example"],
    [OTHER, "other@props.example"],
    [OUTSIDER, "outsider@elsewhere.example"],
  ] as const) {
    await createUser(db, user, email);
  }
  await db.query("update public.profiles set display_name = 'Ada Admin' where id = $1", [ADMIN]);
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Props LLP', $1) returning id", [OWNER]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'attorney'), ($1, $4, 'attorney')", [
    firm,
    ADMIN,
    ATTY,
    OTHER,
  ]);
  otherFirm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Elsewhere PLLC', $1) returning id", [OUTSIDER]);
  acme = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id", [firm, OWNER]);
  const quiet = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Quiet Holdings', $2) returning id", [
    firm,
    ATTY,
  ]);
  walled = await id("insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, 'Quiet acquisition', 'walled', $3) returning id", [
    firm,
    quiet,
    ATTY,
  ]);
  // The firm's properties, made by the server for the tests that only use them.
  await define(db, firm, { key: "tier", label: "Tier", type: "choice", options: TIERS });
  await define(db, firm, { key: "seats", label: "Seats", type: "number" });
  await define(db, firm, { key: "annual_value", label: "Annual value", type: "money" });
  await define(db, firm, { key: "renewal_on", label: "Renewal date", type: "date" });
  await define(db, firm, { key: "relationship_partner", label: "Relationship partner", type: "person" });
  await define(db, firm, { key: "referral_note", label: "Referral note", type: "text" });
  await define(db, firm, { object: "matter", key: "deal_value", label: "Deal value", type: "money" });
}, 60_000);

describe("property definitions", () => {
  it("only an owner or admin makes or changes one, and another firm sees none", async () => {
    const got = await asUser(db, ADMIN, async (tx) => {
      const made = await define(tx, firm, { key: "board_seat", label: "Board seat", type: "text" });
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [ATTY]);
      const byAttorney = await codes(tx, [() => define(tx, firm, { key: "nickname", label: "Nickname", type: "text" })]);
      const attorneyEdit = (await tx.query("update public.property_definitions set label = 'Board role' where id = $1 returning id", [made])).rows;
      const attorneySees = (await one<{ n: number }>("select count(*)::int as n from public.property_definitions where workspace_id = $1", [firm], tx)).n;
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [OUTSIDER]);
      const outsiderSees = (await one<{ n: number }>("select count(*)::int as n from public.property_definitions where workspace_id = $1", [firm], tx)).n;
      const outsiderMakes = await codes(tx, [() => define(tx, firm, { key: "spy", label: "Spy", type: "text" })]);
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [ADMIN]);
      const fixed = await codes(tx, [
        // The key and the type stay what they were made as.
        () => tx.query("update public.property_definitions set key = 'board' where id = $1", [made]),
        () => tx.query("update public.property_definitions set type = 'number' where id = $1", [made]),
        // A key that could leave a SQL expression, a type that isn't one, a label twice.
        () => define(tx, firm, { key: "x') or true --", label: "Odd", type: "text" }),
        () => define(tx, firm, { key: "Upper", label: "Upper", type: "text" }),
        () => define(tx, firm, { key: "colour", label: "Colour", type: "colour" }),
        () => define(tx, firm, { key: "tier_again", label: "tier", type: "text" }),
        // A choice needs options, and only a choice has them.
        () => define(tx, firm, { key: "empty_choice", label: "Empty choice", type: "choice" }),
        () => define(tx, firm, { key: "texty", label: "Texty", type: "text", options: TIERS }),
        () => define(tx, firm, { key: "twice", label: "Twice", type: "choice", options: [TIERS[0]!, { value: "gold", label: "Golden" }] }),
        // A group isn't named as the record's own section, whatever its case.
        () => define(tx, firm, { key: "info", label: "Info", type: "text", group_name: "client Information" }),
      ]);
      const renamed = (await tx.query("update public.property_definitions set label = 'Board role' where id = $1 returning label", [made])).rows;
      return { byAttorney, attorneyEdit, attorneySees, outsiderSees, outsiderMakes, fixed, renamed };
    });
    expect(got.byAttorney).toEqual(["42501"]);
    expect(got.attorneyEdit).toEqual([]);
    expect(got.attorneySees).toBe(8);
    expect(got.outsiderSees).toBe(0);
    expect(got.outsiderMakes).toEqual(["42501"]);
    expect(got.fixed).toEqual(["42501", "42501", "23514", "23514", "23514", "23505", "23514", "23514", "23514", "23514"]);
    expect(got.renamed).toEqual([{ label: "Board role" }]);
  });

  it("a firm keeps at most 100 live properties for each kind of record", async () => {
    await db.query(
      "insert into public.property_definitions (workspace_id, object, key, label, type) select $1, 'person', 'p' || g, 'Person property ' || g, 'text' from generate_series(1, 100) g",
      [firm],
    );
    const got = await asUser(db, ADMIN, async (tx) => {
      const over = await codes(tx, [() => define(tx, firm, { object: "person", key: "one_more", label: "One more", type: "text" })]);
      // Archiving one makes room.
      await tx.query("update public.property_definitions set archived_at = now() where workspace_id = $1 and key = 'p1'", [firm]);
      await define(tx, firm, { object: "person", key: "one_more", label: "One more", type: "text" });
      return { over };
    });
    await db.query("delete from public.property_definitions where workspace_id = $1 and object = 'person'", [firm]);
    expect(got.over).toEqual(["23514"]);
  });

  it("making, changing, archiving and restoring one is in the audit log", async () => {
    const lines = await asUser(db, ADMIN, async (tx) => {
      const made = await define(tx, firm, { key: "origin_story", label: "Origin story", type: "text" });
      await tx.query("update public.property_definitions set label = 'How they found us' where id = $1", [made]);
      await tx.query("update public.property_definitions set archived_at = now() where id = $1", [made]);
      await tx.query("update public.property_definitions set archived_at = null where id = $1", [made]);
      return (
        await tx.query<{ action: string; summary: string; actor_id: string }>(
          "select action, summary, actor_id from public.audit_events where target_id = $1 order by id",
          [made],
        )
      ).rows;
    });
    expect(lines).toEqual([
      { action: "property.created", summary: "Created the client property Origin story", actor_id: ADMIN },
      { action: "property.changed", summary: "Changed the client property How they found us", actor_id: ADMIN },
      { action: "property.archived", summary: "Archived the client property How they found us", actor_id: ADMIN },
      { action: "property.restored", summary: "Restored the client property How they found us", actor_id: ADMIN },
    ]);
  });
});

describe("custom values", () => {
  it("each type holds only its own values, however they're written", async () => {
    const got = await asUser(db, ATTY, async (tx) => {
      await setValues(tx, acme, {
        tier: "gold",
        seats: 12,
        annual_value: 125000.5,
        renewal_on: "2027-03-01",
        relationship_partner: ADMIN,
        referral_note: "Met at the bar association dinner",
      });
      const saved = await valuesOf(tx, acme);
      const bad = await codes(tx, [
        () => setValues(tx, acme, { tier: "bronze" }),
        () => setValues(tx, acme, { tier: 1 }),
        () => setValues(tx, acme, { seats: "12" }),
        () => setValues(tx, acme, { annual_value: 10.555 }),
        () => setValues(tx, acme, { renewal_on: "2027-02-30" }),
        () => setValues(tx, acme, { renewal_on: "March 1" }),
        () => setValues(tx, acme, { relationship_partner: OUTSIDER }),
        () => setValues(tx, acme, { relationship_partner: "not-a-uuid" }),
        () => setValues(tx, acme, { referral_note: "  " }),
        () => setValues(tx, acme, { referral_note: "x".repeat(501) }),
        () => setValues(tx, acme, { referral_note: null }),
        // Text is one line, with nothing blank at either end.
        () => setValues(tx, acme, { referral_note: "Met at\nthe dinner" }),
        () => setValues(tx, acme, { referral_note: "Met at\rthe dinner" }),
        () => setValues(tx, acme, { referral_note: "\tMet at the dinner" }),
        () => setValues(tx, acme, { referral_note: "Met at the dinner\t" }),
        // A property the firm doesn't have, and one of another kind of record.
        () => setValues(tx, acme, { nickname: "Ace" }),
        () => setValues(tx, acme, { deal_value: 10 }),
      ]);
      return { saved, bad };
    });
    expect(got.saved).toEqual({
      tier: "gold",
      seats: 12,
      annual_value: 125000.5,
      renewal_on: "2027-03-01",
      relationship_partner: ADMIN,
      referral_note: "Met at the bar association dinner",
    });
    expect(got.bad).toEqual(Array(17).fill("23514"));
  });

  it("an archived property's values stay as they were, can't be changed, and come back when it's restored", async () => {
    await db.query("update public.clients set properties = '{\"seats\": 40, \"tier\": \"silver\"}' where id = $1", [acme]);
    const got = await asUser(db, ADMIN, async (tx) => {
      await tx.query("update public.property_definitions set archived_at = now() where workspace_id = $1 and object = 'client' and key = 'seats'", [firm]);
      const kept = await valuesOf(tx, acme);
      const frozen = await codes(tx, [
        () => setValues(tx, acme, { seats: 41 }),
        () => tx.query("update public.clients set properties = properties - 'seats' where id = $1", [acme]),
      ]);
      // The record's other values still change around it.
      await setValues(tx, acme, { tier: "gold" });
      await tx.query("update public.property_definitions set archived_at = null where workspace_id = $1 and object = 'client' and key = 'seats'", [firm]);
      await setValues(tx, acme, { seats: 41 });
      return { kept, frozen, after: await valuesOf(tx, acme) };
    });
    expect(got.kept).toEqual({ seats: 40, tier: "silver" });
    expect(got.frozen).toEqual(["23514", "23514"]);
    expect(got.after).toEqual({ seats: 41, tier: "gold" });
  });

  it("an option is archived, never removed: records keep it, nothing new chooses it, and restoring it is the undo", async () => {
    await db.query("update public.clients set properties = '{\"tier\": \"gold\"}' where id = $1", [acme]);
    const GOLD = { value: "gold", label: "Gold" };
    const SILVER = { value: "silver", label: "Silver" };
    const got = await asUser(db, ADMIN, async (tx) => {
      const setOptions = (options: object[]) =>
        tx.query("update public.property_definitions set options = $2 where workspace_id = $1 and object = 'client' and key = 'tier' returning options", [
          firm,
          JSON.stringify(options),
        ]);
      await setOptions([{ ...GOLD, archived: true }, SILVER]);
      // Acme keeps Gold, and its other values still change around it; no value is changed to Gold.
      await setValues(tx, acme, { seats: 3 });
      const kept = await valuesOf(tx, acme);
      await setValues(tx, acme, { tier: "silver" });
      const chooseArchived = await codes(tx, [() => setValues(tx, acme, { tier: "gold" })]);
      const removal = await refused(tx, () => setOptions([SILVER]));
      const shapes = await codes(tx, [
        // An archived option is taken away no more than a live one.
        () => setOptions([{ ...GOLD, archived: true }]),
        // People can still choose one, and archived is true or absent.
        () => setOptions([{ ...GOLD, archived: true }, { ...SILVER, archived: true }]),
        () => setOptions([{ ...GOLD, archived: "yes" }, SILVER]),
        () => setOptions([{ ...GOLD, archived: false }, SILVER]),
      ]);
      // Restoring it is the undo, and labels change freely.
      const restored = (await setOptions([{ value: "gold", label: "Gold partner" }, SILVER])).rows;
      await setValues(tx, acme, { tier: "gold" });
      return { kept, chooseArchived, removal, shapes, restored, after: await valuesOf(tx, acme) };
    });
    expect(got.kept).toEqual({ tier: "gold", seats: 3 });
    expect(got.chooseArchived).toEqual(["23514"]);
    expect(got.removal).toMatchObject({ code: "23514", message: "Archive the option Gold instead of removing it." });
    expect(got.shapes).toEqual(["23514", "23514", "23514", "23514"]);
    expect(got.restored).toEqual([{ options: [{ value: "gold", label: "Gold partner" }, SILVER] }]);
    expect(got.after).toEqual({ tier: "gold", seats: 3 });
  });

  it("a value's write holds its property still, and new properties are counted one at a time", async () => {
    const got = await asUser(db, ADMIN, async (tx) => {
      await setValues(tx, acme, { seats: 4 });
      // FOR SHARE on the definition: an admin's change to it waits for this write, and this write for theirs.
      const held = (
        await tx.query<{ mode: string }>("select mode from pg_locks where pid = pg_backend_pid() and relation = 'public.property_definitions'::regclass")
      ).rows.map((r) => r.mode);
      await define(tx, firm, { object: "matter", key: "lock_probe", label: "Lock probe", type: "text" });
      const counted = (await one<{ n: number }>("select count(*)::int as n from pg_locks where pid = pg_backend_pid() and locktype = 'advisory'", [], tx)).n;
      return { held, counted };
    });
    expect(got.held).toContain("RowShareLock");
    expect(got.counted).toBeGreaterThan(0);
  });

  it("update_property saves a custom value with its history, and refuses one someone else changed first", async () => {
    await db.query("update public.clients set properties = '{}' where id = $1", [acme]);
    const got = await asUser(db, ATTY, async (tx) => {
      const save = async (expected: unknown, value: unknown) =>
        (
          await one<{ r: Record<string, unknown> }>("select public.update_property('client', $1, 'properties.tier', $2::jsonb, $3::jsonb) as r", [
            acme,
            JSON.stringify(expected),
            JSON.stringify(value),
          ], tx)
        ).r;
      // Earlier tests leave the server's own lines on Acme: read only the ones these saves write.
      const since = (await one<{ id: string }>("select coalesce(max(id), 0) as id from public.property_changes", [], tx)).id;
      const first = await save(null, "gold");
      const stale = await save(null, "silver");
      const history = (
        await tx.query<{ property: string; old_value: unknown; new_value: unknown; changed_by: string }>(
          "select property, old_value, new_value, changed_by from public.property_changes where record_id = $1 and property = 'properties.tier' and id > $2 order by id",
          [acme, since],
        )
      ).rows;
      const cleared = await save("gold", null);
      const bad = await refused(tx, () => save(null, "bronze"));
      const odd = await refused(tx, () => save(null, { "x') or true --": 1 }));
      const unknown = await refused(tx, () =>
        one("select public.update_property('client', $1, 'properties.Robert''); drop table clients; --', 'null', '\"x\"')", [acme], tx),
      );
      return { first, stale, history, cleared, after: await valuesOf(tx, acme), bad: bad.code, odd: odd.code, unknown: unknown.code };
    });
    expect(got.first).toEqual({ saved: true, value: "gold" });
    expect(got.stale).toMatchObject({ saved: false, reason: "changed", value: "gold" });
    expect(got.history).toEqual([{ property: "properties.tier", old_value: null, new_value: "gold", changed_by: ATTY }]);
    expect(got.cleared).toEqual({ saved: true, value: null });
    expect(got.after).toEqual({});
    expect(got.bad).toBe("23514");
    expect(got.odd).toBe("23514");
    expect(got.unknown).toBe("22023");
  });

  // Called directly. Through a write, the database refuses another firm's row before it reads anything of that
  // firm's (walls-crm.test.ts, "a write into another firm").
  it("called directly, the value check can't tell someone in another firm who's in this one", async () => {
    const check = (tx: TestTx, person: string) =>
      one<{ ok: boolean }>(
        `select private.custom_value_ok(
           row(gen_random_uuid(), $1, 'client', 'partner', 'Partner', 'person', '[]', 'Custom properties', null, 0,
               null, null, now(), null, now())::public.property_definitions,
           to_jsonb($2::text)) as ok`,
        [firm, person],
        tx,
      );
    expect(await asUser(db, ATTY, async (tx) => (await check(tx, OTHER)).ok)).toBe(true);
    expect(await asUser(db, OUTSIDER, async (tx) => (await check(tx, OTHER)).ok)).toBe(false);
  });

  it("a walled matter's values are as hidden as the matter", async () => {
    await db.query("update public.matters set properties = '{\"deal_value\": 4500000}' where id = $1", [walled]);
    const seen = async (user: string) =>
      asUser(db, user, async (tx) => ({
        matters: (await tx.query("select properties from public.matters where id = $1", [walled])).rows,
        index: (await tx.query("select properties from public.matter_index where id = $1", [walled])).rows,
      }));
    expect(await seen(ATTY)).toEqual({ matters: [{ properties: { deal_value: 4500000 } }], index: [{ properties: { deal_value: 4500000 } }] });
    expect(await seen(OTHER)).toEqual({ matters: [], index: [] });
    expect(await seen(ADMIN)).toEqual({ matters: [], index: [] });
  });

  it("people and matters list their values on their index views", async () => {
    await define(db, firm, { object: "person", key: "bar_number", label: "Bar number", type: "text" });
    const person = await id("insert into public.people (workspace_id, first_name, last_name, created_by, properties) values ($1, 'Lena', 'Ortiz', $2, $3) returning id", [
      firm,
      OWNER,
      JSON.stringify({ bar_number: "NY-5512" }),
    ]);
    const got = await asUser(db, ATTY, async (tx) => (await tx.query("select properties from public.person_index where id = $1", [person])).rows);
    expect(got).toEqual([{ properties: { bar_number: "NY-5512" } }]);
  });
});
