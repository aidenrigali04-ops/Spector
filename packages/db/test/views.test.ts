import { randomUUID } from "node:crypto";
import {
  CLIENT_PROPERTIES,
  CLIENT_VIEW_NAMES,
  MATTER_VIEW_NAMES,
  PERSON_VIEW_NAMES,
  filterToSql,
  MATTER_PROPERTIES,
  OPS_BY_TYPE,
  PERSON_PROPERTIES,
  type Condition,
  type FilterContext,
  type FilterProperty,
  type Segment,
} from "@spector/core";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M1 Clients and matters, slice 4: saved views, each person's tabs, segments, the facts the index
 * views gain for filters, and the export record. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000d1"; // owner
const MARCUS = "00000000-0000-4000-8000-0000000000d2"; // admin
const PRIYA = "00000000-0000-4000-8000-0000000000d3"; // attorney
const DEV = "00000000-0000-4000-8000-0000000000d4"; // attorney
const OUTSIDER = "00000000-0000-4000-8000-0000000000df"; // owner of another firm

let db: TestPg;
let firm: string;
let otherFirm: string;
let acme: string;
let quiet: string;
let maria: string;
let theirs: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;
const count = async (sql: string, params: unknown[], on: TestPg | TestTx) => (await on.query(sql, params)).affectedRows ?? 0;

/** The codes of writes that should each be refused, run one after another. */
async function codes(tx: TestTx, writes: (() => Promise<unknown>)[]): Promise<(string | undefined)[]> {
  const out: (string | undefined)[] = [];
  for (const write of writes) out.push((await refused(tx, write)).code);
  return out;
}

/** Runs a write that should be refused, in a savepoint so the test's transaction carries on, and returns the error. */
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

const READY = { conflicts_status: "cleared", conflicts_checked_at: "2026-12-01T15:00:00Z", engagement_status: "signed" };
let numbered = 0;
const newMatter = (fields: Record<string, unknown> = {}) => {
  numbered += 1;
  const row: Record<string, unknown> = {
    workspace_id: firm,
    client_id: acme,
    number: `2026-${String(numbered).padStart(4, "0")}`,
    name: `Matter ${numbered}`,
    lead_id: RACHEL,
    created_by: RACHEL,
    ...fields,
  };
  const keys = Object.keys(row);
  return id(`insert into public.matters (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id`, Object.values(row));
};

beforeAll(async () => {
  db = await createTestDb();
  // These suites test firm-wide records, so their matters are open to the firm. Walls on what
  // slice 4 adds are tested in walls-slice4.test.ts.
  await db.query("alter table public.matters alter column access set default 'open'");
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, MARCUS, "marcus.ortiz@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  await createUser(db, OUTSIDER, "sam@otherfirm.example");
  await db.query("update public.profiles set display_name = 'Rachel Lee' where id = $1", [RACHEL]);

  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'attorney'), ($1, $4, 'attorney')",
    [firm, MARCUS, PRIYA, DEV],
  );
  otherFirm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Other Firm PLLC', $1) returning id", [OUTSIDER]);
  const client = (ws: string, kind: string, name: string, status = "client") =>
    id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, $2, $3, $4, $5) returning id", [
      ws,
      kind,
      name,
      status,
      ws === firm ? RACHEL : OUTSIDER,
    ]);
  acme = await client(firm, "organization", "Acme Corp");
  quiet = await client(firm, "organization", "Quiet Holdings", "lead");
  maria = await client(firm, "person", "Maria Alvarez");
  theirs = await client(otherFirm, "organization", "Their Client");
}, 60_000);

describe("saved views", () => {
  it("a private view is its owner's alone; a firm view is everyone's, and only its owner or an admin changes it", async () => {
    const seen = await asUser(db, PRIYA, async (tx) => {
      const mine = await id(
        "insert into public.saved_views (workspace_id, object, name, visibility, params) values ($1, 'client', 'My leads', 'private', 'status=lead') returning id",
        [firm],
        tx,
      );
      const shared = await id(
        "insert into public.saved_views (workspace_id, object, name, visibility, params) values ($1, 'client', 'Commercial clients', 'firm', 'area=Commercial') returning id",
        [firm],
        tx,
      );
      const owner = await one<{ owner_id: string; updated_by: string }>("select owner_id, updated_by from public.saved_views where id = $1", [mine], tx);

      // Someone else's view, a view for another firm, and a filter longer than 4,000 characters are refused.
      const forMarcus = await refused(tx, () =>
        tx.query("insert into public.saved_views (workspace_id, object, name, owner_id) values ($1, 'client', 'For Marcus', $2)", [firm, MARCUS]),
      );
      const elsewhere = await refused(tx, () =>
        tx.query("insert into public.saved_views (workspace_id, object, name) values ($1, 'client', 'Theirs')", [otherFirm]),
      );
      const long = await refused(tx, () =>
        tx.query("insert into public.saved_views (workspace_id, object, name, params) values ($1, 'client', 'Long', $2)", [firm, "q=".padEnd(4001, "x")]),
      );
      return { mine, shared, owner, refusals: [forMarcus.code, elsewhere.code, long.code] };
    });
    expect(seen.owner).toEqual({ owner_id: PRIYA, updated_by: PRIYA });
    expect(seen.refusals).toEqual(["42501", "42501", "23514"]);

    // Commit both views so the others can see them.
    const mine = await id(
      "insert into public.saved_views (workspace_id, object, name, visibility, params, owner_id, updated_by) values ($1, 'client', 'My leads', 'private', 'status=lead', $2, $2) returning id",
      [firm, PRIYA],
    );
    const shared = await id(
      "insert into public.saved_views (workspace_id, object, name, visibility, params, owner_id, updated_by) values ($1, 'client', 'Commercial clients', 'firm', 'area=Commercial', $2, $2) returning id",
      [firm, PRIYA],
    );
    const visible = (user: string) =>
      asUser(db, user, async (tx) => (await tx.query<{ name: string }>("select name from public.saved_views order by name")).rows.map((r) => r.name));
    expect(await visible(PRIYA)).toEqual(["Commercial clients", "My leads"]);
    expect(await visible(RACHEL)).toEqual(["Commercial clients"]);
    expect(await visible(MARCUS)).toEqual(["Commercial clients"]);
    expect(await visible(DEV)).toEqual(["Commercial clients"]);
    expect(await visible(OUTSIDER)).toEqual([]);

    // Dev, an attorney, can't change or delete Priya's views, shared or not.
    const dev = await asUser(db, DEV, async (tx) => ({
      renamed: await count("update public.saved_views set name = 'Mine now' where id = any($1)", [[mine, shared]], tx),
      deleted: await count("delete from public.saved_views where id = any($1)", [[mine, shared]], tx),
    }));
    expect(dev).toEqual({ renamed: 0, deleted: 0 });

    // Marcus, an admin, changes and deletes the firm's view, but not Priya's private one, and can't make hers private.
    const marcus = await asUser(db, MARCUS, async (tx) => {
      const renamed = await count("update public.saved_views set name = 'Commercial', params = 'area=Commercial&owner=me' where id = any($1)", [[mine, shared]], tx);
      const stamp = await one<{ updated_by: string; name: string }>("select updated_by, name from public.saved_views where id = $1", [shared], tx);
      const hidden = await refused(tx, () => tx.query("update public.saved_views set visibility = 'private' where id = $1", [shared]));
      const deleted = await count("delete from public.saved_views where id = any($1)", [[mine, shared]], tx);
      return { renamed, stamp, hidden: hidden.code, deleted };
    });
    expect(marcus).toEqual({ renamed: 1, stamp: { updated_by: MARCUS, name: "Commercial" }, hidden: "42501", deleted: 1 });

    // Priya makes hers private and deletes her own.
    const priya = await asUser(db, PRIYA, async (tx) => ({
      shared: await count("update public.saved_views set visibility = 'private' where id = $1", [shared], tx),
      deleted: await count("delete from public.saved_views where id = any($1)", [[mine, shared]], tx),
    }));
    expect(priya).toEqual({ shared: 1, deleted: 2 });

    // The view's firm, kind and owner never change.
    const kept = await id("insert into public.saved_views (workspace_id, object, name, owner_id) values ($1, 'client', 'Kept', $2) returning id", [firm, PRIYA]);
    const fixed = await asUser(db, PRIYA, async (tx) => [
      (await refused(tx, () => tx.query("update public.saved_views set workspace_id = $2 where id = $1", [kept, otherFirm]))).code,
      (await refused(tx, () => tx.query("update public.saved_views set object = 'matter' where id = $1", [kept]))).code,
      (await refused(tx, () => tx.query("update public.saved_views set owner_id = $2 where id = $1", [kept, DEV]))).code,
    ]);
    expect(fixed).toEqual(["42501", "42501", "42501"]);
    await db.query("delete from public.saved_views");
  });

  it("view names are unique per person and among the firm's views", async () => {
    const codes = await asUser(db, PRIYA, async (tx) => {
      const add = (name: string, visibility = "private", object = "client") =>
        tx.query("insert into public.saved_views (workspace_id, object, name, visibility) values ($1, $2, $3, $4) returning id", [firm, object, name, visibility]);
      await add("Big clients");
      const again = await refused(tx, () => add("big CLIENTS"));
      const accents = await refused(tx, () => add("Bíg clients"));
      await add("Big clients", "private", "matter");
      await add("Shared work", "firm");
      return { again: again.code, accents: accents.code };
    });
    expect(codes).toEqual({ again: "23505", accents: "23505" });

    // Another person may use the same name for their own view, but not for a second firm view.
    await db.query("insert into public.saved_views (workspace_id, object, name, visibility, owner_id) values ($1, 'client', 'Shared work', 'firm', $2)", [firm, PRIYA]);
    const dev = await asUser(db, DEV, async (tx) => {
      await tx.query("insert into public.saved_views (workspace_id, object, name) values ($1, 'client', 'Big clients')", [firm]);
      const view = await id("insert into public.saved_views (workspace_id, object, name) values ($1, 'client', 'shared WORK') returning id", [firm], tx);
      const shared = await refused(tx, () => tx.query("update public.saved_views set visibility = 'firm' where id = $1", [view]));
      const firmWide = await refused(tx, () =>
        tx.query("insert into public.saved_views (workspace_id, object, name, visibility) values ($1, 'client', 'Shared Work', 'firm')", [firm]),
      );
      return { shared: shared.code, firmWide: firmWide.code };
    });
    expect(dev).toEqual({ shared: "23505", firmWide: "23505" });
    await db.query("delete from public.saved_views");
  });
});

describe("tabs", () => {
  it("tabs are each person's own", async () => {
    await db.query("insert into public.view_tabs (workspace_id, user_id, object, tabs) values ($1, $2, 'client', '{all,mine,leads}')", [firm, PRIYA]);
    const dev = await asUser(db, DEV, async (tx) => {
      const before = (await tx.query("select * from public.view_tabs")).rows.length;
      const changed = await count("update public.view_tabs set tabs = '{all}' where user_id = $1", [PRIYA], tx);
      const removed = await count("delete from public.view_tabs where user_id = $1", [PRIYA], tx);
      const forPriya = await refused(tx, () =>
        tx.query("insert into public.view_tabs (workspace_id, user_id, object, tabs) values ($1, $2, 'matter', '{all}')", [firm, PRIYA]),
      );
      await tx.query("insert into public.view_tabs (workspace_id, object, tabs) values ($1, 'client', '{all,attention}')", [firm]);
      const own = (await tx.query<{ user_id: string; tabs: string[] }>("select user_id, tabs from public.view_tabs")).rows;
      const tooMany = await refused(tx, () =>
        tx.query("update public.view_tabs set tabs = $2 where user_id = $1", [DEV, Array.from({ length: 21 }, (_, i) => `t${i}`)]),
      );
      const elsewhere = await refused(tx, () =>
        tx.query("insert into public.view_tabs (workspace_id, object, tabs) values ($1, 'client', '{all}')", [otherFirm]),
      );
      return { before, changed, removed, forPriya: forPriya.code, own, tooMany: tooMany.code, elsewhere: elsewhere.code };
    });
    expect(dev).toEqual({
      before: 0,
      changed: 0,
      removed: 0,
      forPriya: "42501",
      own: [{ user_id: DEV, tabs: ["all", "attention"] }],
      tooMany: "23514",
      elsewhere: "42501",
    });
    const priya = await asUser(db, PRIYA, async (tx) => (await tx.query<{ tabs: string[] }>("select tabs from public.view_tabs")).rows);
    expect(priya).toEqual([{ tabs: ["all", "mine", "leads"] }]);
    await db.query("delete from public.view_tabs");
  });
});

describe("segments", () => {
  it("a segment's members are live records of its kind in its firm", async () => {
    const person = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Robert', 'Jones', $2) returning id", [
      firm,
      RACHEL,
    ]);
    const gonePerson = await id(
      "insert into public.people (workspace_id, first_name, last_name, created_by, deleted_at, deleted_by) values ($1, 'Gone', 'Person', $2, now(), $2) returning id",
      [firm, RACHEL],
    );
    const goneClient = await id(
      "insert into public.clients (workspace_id, kind, name, status, created_by, deleted_at, deleted_by) values ($1, 'organization', 'Gone Co', 'lead', $2, now(), $2) returning id",
      [firm, RACHEL],
    );
    const matter = await newMatter();
    const goneMatter = await newMatter({ deleted_at: "2026-12-01T15:00:00Z", deleted_by: RACHEL });

    const result = await asUser(db, PRIYA, async (tx) => {
      const segment = (object: string, name: string, kind = "fixed", params: string | null = null) =>
        id("insert into public.segments (workspace_id, object, name, kind, params) values ($1, $2, $3, $4, $5) returning id", [firm, object, name, kind, params], tx);
      const clients = await segment("client", "Spring mailing");
      const people = await segment("person", "Holiday cards");
      const matters = await segment("matter", "Year-end review");
      const followed = await segment("client", "Commercial leads", "filter", "status=lead&area=Commercial");
      const add = (seg: string, record: string) => tx.query("insert into public.segment_members (segment_id, workspace_id, record_id) values ($1, $2, $3)", [seg, firm, record]);

      await add(clients, acme);
      await add(people, person);
      await add(people, maria); // a client who is a person is in the People index too
      await add(matters, matter);
      const refusals = await codes(tx, [
          () => add(clients, person), // a person isn't a client
          () => add(clients, goneClient), // deleted
          () => add(clients, theirs), // another firm's
          () => add(people, acme), // an organization isn't a person
          () => add(people, gonePerson),
          () => add(matters, goneMatter),
          () => add(matters, acme),
        () => add(followed, acme), // a segment from filters has no members of its own
      ]);
      const shapes = await codes(tx, [
        () => segment("client", "No filters", "filter", null),
        () => segment("client", "Filters on a fixed one", "fixed", "status=lead"),
        () => segment("client", "spring MAILING"),
      ]);
      const creator = await one<{ created_by: string; added_by: string }>(
        "select s.created_by, m.added_by from public.segments s join public.segment_members m on m.segment_id = s.id where s.id = $1",
        [clients],
        tx,
      );
      return { refusals, shapes, creator };
    });
    expect(result.refusals).toEqual(Array(8).fill("23514"));
    expect(result.shapes).toEqual(["23514", "23514", "23505"]);
    expect(result.creator).toEqual({ created_by: PRIYA, added_by: PRIYA });

    // Committed, so the others can see them.
    const spring = await id("insert into public.segments (workspace_id, object, name, created_by) values ($1, 'client', 'Spring mailing', $2) returning id", [firm, PRIYA]);
    await db.query("insert into public.segment_members (segment_id, workspace_id, record_id, added_by) values ($1, $2, $3, $4), ($1, $2, $5, $4)", [spring, firm, acme, PRIYA, quiet]);

    // Any member removes a member; only the creator or an admin renames or deletes the segment.
    const dev = await asUser(db, DEV, async (tx) => ({
      removed: await count("delete from public.segment_members where segment_id = $1 and record_id = $2", [spring, acme], tx),
      renamed: await count("update public.segments set name = 'Dev''s list' where id = $1", [spring], tx),
      deleted: await count("update public.segments set deleted_at = now() where id = $1", [spring], tx),
    }));
    expect(dev).toEqual({ removed: 1, renamed: 0, deleted: 0 });
    const marcus = await asUser(db, MARCUS, async (tx) => count("update public.segments set name = 'Spring mailing 2027' where id = $1", [spring], tx));
    expect(marcus).toBe(1);

    // A deleted segment takes no members, and another firm sees none of it.
    await db.query("update public.segments set deleted_at = now() where id = $1", [spring]);
    const late = await asUser(db, PRIYA, async (tx) =>
      (await refused(tx, () => tx.query("insert into public.segment_members (segment_id, workspace_id, record_id) values ($1, $2, $3)", [spring, firm, maria]))).code,
    );
    expect(late).toBe("23514");
    const outsider = await asUser(db, OUTSIDER, async (tx) => ({
      segments: (await tx.query("select * from public.segments")).rows.length,
      members: (await tx.query("select * from public.segment_members")).rows.length,
      joined: (await refused(tx, () => tx.query("insert into public.segment_members (segment_id, workspace_id, record_id) values ($1, $2, $3)", [spring, firm, theirs]))).code,
    }));
    expect(outsider).toEqual({ segments: 0, members: 0, joined: "42501" });
  });

  it("add_segment_members adds only who isn't in it yet, and remove_segment_members takes out only those named", async () => {
    const seen = await asUser(db, PRIYA, async (tx) => {
      const seg = await id("insert into public.segments (workspace_id, object, name) values ($1, 'client', 'Bulk mailing') returning id", [firm], tx);
      const added = (await one<{ ids: string[] }>("select public.add_segment_members($1, $2) as ids", [seg, [acme, quiet]], tx)).ids;
      const again = (await one<{ ids: string[] }>("select public.add_segment_members($1, $2) as ids", [seg, [acme, maria, maria]], tx)).ids;
      const removed = (await one<{ ids: string[] }>("select public.remove_segment_members($1, $2) as ids", [seg, [acme, theirs]], tx)).ids;
      const members = (await tx.query<{ record_id: string; added_by: string }>("select record_id, added_by from public.segment_members where segment_id = $1 order by record_id", [seg])).rows;
      const tooMany = (await refused(tx, () => tx.query("select public.add_segment_members($1, array_fill($2::uuid, array[10001]))", [seg, acme]))).code;
      return { seg, added, again, removed, members, tooMany };
    });
    expect([...seen.added].sort()).toEqual([acme, quiet].sort());
    expect(seen.again).toEqual([maria]);
    expect(seen.removed).toEqual([acme]);
    expect(seen.members).toEqual([maria, quiet].sort().map((record_id) => ({ record_id, added_by: PRIYA })));
    expect(seen.tooMany).toBe("22023");

    // Another firm's segment takes nothing from them, and gives nothing up.
    const outsider = await asUser(db, OUTSIDER, async (tx) => ({
      added: (await one<{ ids: string[] }>("select public.add_segment_members($1, $2) as ids", [seen.seg, [theirs]], tx)).ids,
      removed: (await one<{ ids: string[] }>("select public.remove_segment_members($1, $2) as ids", [seen.seg, [quiet, maria]], tx)).ids,
    }));
    expect(outsider).toEqual({ added: [], removed: [] });
  });
});

describe("index views", () => {
  it("the index views list a client's matter kinds, a matter's party roles and each record's segments", async () => {
    const supply = await newMatter({ client_id: maria, status: "open", practice_area: "Litigation", ...READY });
    await newMatter({ client_id: maria, practice_area: "Employment" });
    await newMatter({ client_id: maria, practice_area: "EMPLOYMENT" }); // the same area, typed another way
    await newMatter({ client_id: maria, status: "closed", practice_area: "Real estate", opened_on: "2026-01-15", closed_on: "2026-03-01", ...READY, deleted_at: "2026-12-01T15:00:00Z", deleted_by: RACHEL });
    await newMatter({ client_id: maria });

    const witness = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Will', 'Witness', $2) returning id", [firm, RACHEL]);
    const adverse = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Ada', 'Verse', $2) returning id", [firm, RACHEL]);
    await db.query(
      `insert into public.matter_parties (workspace_id, matter_id, role, person_id, organization, created_by, removed_at) values
         ($1, $2, 'adverse_party', $3, null, $5, null),
         ($1, $2, 'opposing_counsel', null, 'Baker Lane LLP', $5, null),
         ($1, $2, 'witness', $4, null, $5, now())`,
      [firm, supply, adverse, witness, RACHEL],
    );

    const segment = (object: string, name: string) =>
      id("insert into public.segments (workspace_id, object, name, created_by) values ($1, $2, $3, $4) returning id", [firm, object, name, PRIYA]);
    const vip = await segment("client", "VIP");
    const old = await segment("client", "Old list");
    const cards = await segment("person", "Cards");
    const review = await segment("matter", "Review");
    const join = (seg: string, record: string) =>
      db.query("insert into public.segment_members (segment_id, workspace_id, record_id, added_by) values ($1, $2, $3, $4)", [seg, firm, record, PRIYA]);
    await join(vip, maria);
    await join(old, maria);
    await join(cards, maria);
    await join(cards, adverse);
    await join(review, supply);
    await db.query("update public.segments set deleted_at = now() where id = $1", [old]);

    const seen = await asUser(db, PRIYA, async (tx) => ({
      clients: (
        await tx.query(
          "select name, matter_kinds, matter_statuses, matter_practices, segment_ids from public.client_index where id = any($1) order by name",
          [[maria, quiet]],
        )
      ).rows,
      people: (await tx.query("select name, segment_ids from public.person_index where id = any($1) order by name", [[maria, adverse, witness]])).rows,
      matter: await one("select party_roles, client_status, conflicts_status, engagement_status, segment_ids from public.matter_index where id = $1", [supply], tx),
    }));
    expect(seen.clients).toEqual([
      {
        name: "Maria Alvarez",
        matter_kinds: ["intake|employment", "open|litigation"],
        matter_statuses: ["intake", "open"],
        matter_practices: ["employment", "litigation"],
        segment_ids: [vip],
      },
      { name: "Quiet Holdings", matter_kinds: [], matter_statuses: [], matter_practices: [], segment_ids: [] },
    ]);
    expect(seen.people).toEqual([
      { name: "Ada Verse", segment_ids: [cards] },
      { name: "Maria Alvarez", segment_ids: [cards] },
      { name: "Will Witness", segment_ids: [] },
    ]);
    expect(seen.matter).toEqual({
      party_roles: ["adverse_party", "opposing_counsel"],
      client_status: "client",
      conflicts_status: "cleared",
      engagement_status: "signed",
      segment_ids: [review],
    });
  });
});

describe("filters on the index views", () => {
  const FIXED = "00000000-0000-4000-8000-00000000e001";
  const FROM_FILTERS = "00000000-0000-4000-8000-00000000e002";

  /** A value each type's operators take, so every condition compiles. */
  function sample(property: FilterProperty, op: string): unknown {
    if (op === "last_days" || op === "over_days") return 30;
    switch (property.type) {
      case "text":
        return "a(b)*";
      case "choice":
        return [property.options?.[0]?.value ?? "Litigation"];
      case "member":
        return ["me"];
      case "number":
        return 1;
      case "date":
      case "datetime":
        return "2026-12-01";
      case "boolean":
        return true;
      case "tags":
        return [property.options![0]!.value];
      case "matter":
        return { status: ["open"], practice: ["Litigation"] };
      case "segment":
        return FIXED;
    }
  }

  const ctx = (segments: Segment[]): FilterContext => ({
    now: new Date("2026-12-07T14:00:00Z"),
    timeZone: "America/New_York",
    me: PRIYA,
    segments: new Map(segments.map((s) => [s.id, s])),
  });

  /** Binds values after the firm's $1. */
  const binder = () => {
    const params: unknown[] = [];
    return { params, bind: (v: unknown) => (params.push(v), `$${params.length + 1}`) };
  };

  /** The names of the rows of `view` a member reads through these filters. */
  async function names(tx: TestTx, view: string, sql: string, params: unknown[]): Promise<string[]> {
    const r = await tx.query<{ name: string }>(`select name from public.${view} where workspace_id = $1 and (${sql}) order by name`, [firm, ...params]);
    return r.rows.map((x) => x.name);
  }

  it("every operator on every property runs on its index view, for a member", async () => {
    const lists: [string, readonly FilterProperty[]][] = [
      ["client_index", CLIENT_PROPERTIES],
      ["person_index", PERSON_PROPERTIES],
      ["matter_index", MATTER_PROPERTIES],
    ];
    const at = ctx([
      { id: FIXED, kind: "fixed", params: null },
      { id: FROM_FILTERS, kind: "filter", params: `more=${encodeURIComponent('[["name","contains","a"]]')}` },
    ]);
    const failures = await asUser(db, PRIYA, async (tx) => {
      const out: string[] = [];
      for (const [view, properties] of lists) {
        for (const property of properties) {
          for (const op of OPS_BY_TYPE[property.type]) {
            for (const value of property.type === "segment" ? [FIXED, FROM_FILTERS] : [sample(property, op)]) {
              const { params, bind } = binder();
              const sql = filterToSql({ more: [{ property: property.key, op, value }], adv: [] }, properties, at, bind);
              if (sql === null) {
                out.push(`${view} ${property.key} ${op}: left out`);
                continue;
              }
              await tx.query("savepoint each");
              try {
                await names(tx, view, sql, params);
                await tx.query("release savepoint each");
              } catch (err) {
                await tx.query("rollback to savepoint each");
                out.push(`${view} ${property.key} ${op}: ${(err as Error).message}`);
              }
            }
          }
        }
      }
      return out;
    });
    expect(failures).toEqual([]);
  }, 30_000); // Every operator on every property: a few hundred queries, slow on a loaded machine.

  it("finds what it says: matters, segments, roles, groups, and text as itself", async () => {
    await db.query("update public.clients set source = 'Referral (old) *50%' where id = $1", [acme]);
    await db.query("update public.clients set source = 'Referral old 50' where id = $1", [quiet]);
    const vip = (await one<{ id: string }>("select id from public.segments where name = 'VIP'")).id;
    const at = ctx([{ id: vip, kind: "fixed", params: null }]);
    const found = await asUser(db, PRIYA, async (tx) => {
      const run = (view: string, properties: readonly FilterProperty[], more: Condition[], adv: Condition[][] = []) => {
        const { params, bind } = binder();
        return names(tx, view, filterToSql({ more, adv }, properties, at, bind)!, params);
      };
      return {
        litigation: await run("client_index", CLIENT_PROPERTIES, [{ property: "matters", op: "has", value: { status: ["open"], practice: ["litigation"] } }]),
        noMatters: await run("client_index", CLIENT_PROPERTIES, [{ property: "matters", op: "has_none", value: {} }]),
        vip: await run("client_index", CLIENT_PROPERTIES, [{ property: "segment", op: "in", value: vip }]),
        literal: await run("client_index", CLIENT_PROPERTIES, [{ property: "source", op: "contains", value: "(old) *50%" }]),
        either: await run(
          "client_index",
          CLIENT_PROPERTIES,
          [],
          [[{ property: "status", op: "any", value: ["lead"] }], [{ property: "kind", op: "any", value: ["person"] }]],
        ),
        adverse: await run("person_index", PERSON_PROPERTIES, [{ property: "party_roles", op: "any", value: ["adverse_party"] }]),
        parties: await run("matter_index", MATTER_PROPERTIES, [
          { property: "lead_id", op: "none", value: ["me"] },
          { property: "party_roles", op: "all", value: ["adverse_party", "opposing_counsel"] },
        ]),
      };
    });
    expect(found).toEqual({
      litigation: ["Maria Alvarez"],
      noMatters: ["Quiet Holdings"],
      vip: ["Maria Alvarez"],
      literal: ["Acme Corp"],
      either: ["Maria Alvarez", "Quiet Holdings"],
      adverse: ["Ada Verse"],
      parties: [expect.stringMatching(/^Matter \d+$/)],
    });
  });
});

describe("exports", () => {
  const record = (tx: TestTx, ws: string, object: string, format: string, rows: number, view: { id?: string; builtin?: string } = {}) =>
    tx.query("select public.record_export($1, $2, $3, $4, $5, $6)", [ws, object, format, rows, view.id ?? null, view.builtin ?? null]);
  const lines = (tx: TestTx) =>
    tx
      .query<{ action: string; summary: string; actor_id: string; detail: unknown }>(
        "select action, summary, actor_id, detail from public.audit_events where workspace_id = $1 and action like '%.exported' order by id",
        [firm],
      )
      .then((r) => r.rows);

  it("a member records their own export, and a trigger puts it in the audit log", async () => {
    const logged = await asUser(db, PRIYA, async (tx) => {
      const commercial = await id(
        "insert into public.saved_views (workspace_id, object, name, visibility) values ($1, 'client', 'Commercial clients', 'firm') returning id",
        [firm],
        tx,
      );
      await record(tx, firm, "client", "xlsx", 150, { id: commercial });
      await record(tx, firm, "person", "csv", 1);
      await record(tx, firm, "matter", "csv", 12, { builtin: "All matters" });
      const bad = await codes(tx, [
        () => record(tx, firm, "agreement", "csv", 1),
        () => record(tx, firm, "client", "pdf", 1),
        () => record(tx, firm, "client", "csv", 10001),
        () => record(tx, otherFirm, "client", "csv", 1),
        // Not written directly, not someone else's, not changed afterwards, and not an audit line of their own making.
        () => tx.query("insert into public.record_exports (workspace_id, object, format, row_count) values ($1, 'client', 'csv', 1)", [firm]),
        () =>
          tx.query("insert into public.record_exports (workspace_id, exported_by, object, format, row_count) values ($1, $2, 'client', 'csv', 1)", [
            firm,
            DEV,
          ]),
        () => tx.query("update public.record_exports set row_count = 0"),
        () => tx.query("select private.audit($1, 'clients.exported', 'Exported 9 clients to CSV')", [firm]),
      ]);
      return { bad, events: await lines(tx) };
    });
    expect(logged.bad).toEqual(["23514", "23514", "23514", "42501", "42501", "42501", "42501", "42501"]);
    expect(logged.events).toEqual([
      { action: "clients.exported", summary: "Exported 150 clients to Excel", actor_id: PRIYA, detail: { format: "xlsx", count: 150, view: "Commercial clients" } },
      { action: "people.exported", summary: "Exported 1 person to CSV", actor_id: PRIYA, detail: { format: "csv", count: 1, view: null } },
      { action: "matters.exported", summary: "Exported 12 matters to CSV", actor_id: PRIYA, detail: { format: "csv", count: 12, view: "All matters" } },
    ]);
  });

  it("keeps a view's name only when the firm may see it: a firm view or a built-in one", async () => {
    const views = await asUser(db, PRIYA, async (tx) => {
      const mine = await id("insert into public.saved_views (workspace_id, object, name) values ($1, 'client', 'Clients to drop') returning id", [firm], tx);
      const firmView = await id(
        "insert into public.saved_views (workspace_id, object, name, visibility) values ($1, 'client', 'Firm pipeline', 'firm') returning id",
        [firm],
        tx,
      );
      await record(tx, firm, "client", "csv", 4, { id: mine });
      await record(tx, firm, "client", "csv", 4, { id: firmView });
      await record(tx, firm, "matter", "csv", 4, { id: firmView }); // a client view isn't a matter export's
      await record(tx, firm, "client", "csv", 4, { id: randomUUID() });
      await record(tx, firm, "client", "csv", 4, { builtin: "Leads" });
      await record(tx, firm, "client", "csv", 4, { builtin: "Clients Priya is dropping" });
      return (await lines(tx)).map((l) => (l.detail as { view: string | null }).view);
    });
    expect(views).toEqual([null, "Firm pipeline", null, null, "Leads", null]);
  });

  it("the database's built-in view names are core's", async () => {
    const accepted = await asUser(db, PRIYA, async (tx) => {
      const names: [string, string][] = [
        ...Object.values(CLIENT_VIEW_NAMES).map((n) => ["client", n] as [string, string]),
        ...Object.values(PERSON_VIEW_NAMES).map((n) => ["person", n] as [string, string]),
        ...Object.values(MATTER_VIEW_NAMES).map((n) => ["matter", n] as [string, string]),
      ];
      for (const [object, builtin] of names) await record(tx, firm, object, "csv", 1, { builtin });
      return (await lines(tx)).map((l) => (l.detail as { view: string | null }).view);
    });
    expect(accepted).toEqual([...Object.values(CLIENT_VIEW_NAMES), ...Object.values(PERSON_VIEW_NAMES), ...Object.values(MATTER_VIEW_NAMES)]);
  });

  it("a member of the firm sees their own exports; its admins see everyone's; someone who left sees none", async () => {
    const seen = await asUser(db, PRIYA, async (tx) => {
      await record(tx, firm, "client", "csv", 3);
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [DEV]);
      await record(tx, firm, "client", "csv", 2);
      await tx.query("reset role");
      await tx.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, DEV]);
      await tx.query("set local role authenticated");
      const counts: Record<string, number> = {};
      for (const [who, user] of [
        ["priya", PRIYA],
        ["dev", DEV],
        ["marcus", MARCUS],
        ["outsider", OUTSIDER],
      ] as const) {
        await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
        counts[who] = (await one<{ n: number }>("select count(*)::int as n from public.record_exports where workspace_id = $1", [firm], tx)).n;
      }
      return counts;
    });
    expect(seen).toEqual({ priya: 1, dev: 0, marcus: 2, outsider: 0 });
  });
});

describe("bulk work", () => {
  type Changes = { changed: { id: string; before: unknown }[]; unchanged: number };

  it("bulk_update changes what the asker may change, with history, and bulk_revert leaves later changes", async () => {
    const seen = await asUser(db, PRIYA, async (tx) => {
      await tx.query("update public.clients set responsible_id = $2 where id = $1", [maria, DEV]);
      const { r } = await one<{ r: Changes }>("select public.bulk_update('client', $1, 'responsible_id', to_jsonb($2::text)) as r", [[acme, quiet, maria], DEV], tx);
      const history = (
        await tx.query<{ record_id: string; old_value: unknown; new_value: unknown; changed_by: string }>(
          "select record_id, old_value, new_value, changed_by from public.property_changes where property = 'responsible_id' and record_id = any($1) and new_value = to_jsonb($2::text) and changed_by = $3 order by record_id",
          [[acme, quiet], DEV, PRIYA],
        )
      ).rows;
      // Marcus changes one of them after: Undo leaves his change.
      await tx.query("update public.clients set responsible_id = $2 where id = $1", [quiet, MARCUS]);
      const { undone } = await one<{ undone: unknown }>("select public.bulk_revert('client', 'responsible_id', to_jsonb($1::text), $2) as undone", [DEV, JSON.stringify(r.changed)], tx);
      const after = (await tx.query<{ id: string; responsible_id: string | null }>("select id, responsible_id from public.clients where id = any($1)", [[acme, quiet, maria]])).rows;
      const bad = await codes(tx, [
        () => tx.query(`select public.bulk_update('client', $1, 'name', '"Acme"')`, [[acme]]),
        () => tx.query(`select public.bulk_update('client', $1, 'email', '"a@acme.example"')`, [[acme]]),
        () => tx.query(`select public.bulk_update('matter', $1, 'number', '"2026-9999"')`, [[acme]]),
        () => tx.query(`select public.bulk_update('matter', $1, 'conflicts_status', '"cleared"')`, [[acme]]),
        // A matter's practice area picks its work stages, which Undo can't put back: set it one matter at a time.
        () => tx.query(`select public.bulk_update('matter', $1, 'practice_area', '"Employment"')`, [[acme]]),
        () => tx.query(`select public.bulk_update('client', $1, 'domain', '"acme.example"')`, [[acme]]),
        () => tx.query(`select public.bulk_update('client', $1, 'address', '"1 Main Street"')`, [[acme]]),
        () => tx.query(`select public.bulk_update('invoice', $1, 'status', '"paid"')`, [[acme]]),
        () => tx.query(`select public.bulk_update('client', array_fill($1::uuid, array[10001]), 'status', '"lead"')`, [acme]),
      ]);
      return { r, history, undone, after, bad };
    });
    expect(seen.r.unchanged).toBe(1);
    expect(seen.r.changed.map((c) => c.id).sort()).toEqual([acme, quiet].sort());
    expect(seen.r.changed.every((c) => c.before === null)).toBe(true);
    expect(seen.history).toEqual([acme, quiet].sort().map((record_id) => ({ record_id, old_value: null, new_value: DEV, changed_by: PRIYA })));
    expect(seen.undone).toEqual({ reverted: 1, skipped: 1, kept: 0 });
    expect(Object.fromEntries(seen.after.map((a) => [a.id, a.responsible_id]))).toEqual({ [acme]: null, [quiet]: MARCUS, [maria]: DEV });
    expect(seen.bad).toEqual(Array(9).fill("22023"));
  });

  it("bulk_revert puts back what it can when one Responsible has left the firm and another client is deleted", async () => {
    const [left, stays, leaves, deleted] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const seen = await asUser(db, RACHEL, async (tx) => {
      await tx.query("reset role");
      await tx.query("insert into auth.users (id, email) values ($1, 'left@haleortiz.example')", [left]);
      await tx.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, left]);
      for (const [client, name, responsible] of [
        [stays, "Stays LLC", DEV],
        [leaves, "Leaves LLC", left],
        [deleted, "Deleted LLC", DEV],
      ]) {
        await tx.query("insert into public.clients (id, workspace_id, kind, name, responsible_id) values ($1, $2, 'organization', $3, $4)", [client, firm, name, responsible]);
      }
      await tx.query("set local role authenticated");
      const { r } = await one<{ r: Changes }>("select public.bulk_update('client', $1, 'responsible_id', to_jsonb($2::text)) as r", [[stays, leaves, deleted], MARCUS], tx);
      await tx.query("reset role");
      await tx.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, left]);
      await tx.query("set local role authenticated");
      await tx.query("select public.bulk_delete('client', $1)", [[deleted]]);
      const { undone } = await one<{ undone: unknown }>("select public.bulk_revert('client', 'responsible_id', to_jsonb($1::text), $2) as undone", [MARCUS, JSON.stringify(r.changed)], tx);
      const now = (await tx.query<{ id: string; responsible_id: string }>("select id, responsible_id from public.clients where id = any($1)", [[stays, leaves]])).rows;
      return { changed: r.changed.length, undone, now: Object.fromEntries(now.map((c) => [c.id, c.responsible_id])) };
    });
    expect(seen.changed).toBe(3);
    // The one who left can't be Responsible again, so that client keeps Marcus. The deleted one is left alone.
    expect(seen.undone).toEqual({ reverted: 1, skipped: 1, kept: 1 });
    expect(seen.now).toEqual({ [stays]: DEV, [leaves]: MARCUS });
  });

  it("bulk_delete skips what refuses and says why", async () => {
    const seen = await asUser(db, RACHEL, async (tx) => {
      // A member's insert can't read its new row back (the walls read the statement's snapshot): the id comes first.
      const lone = randomUUID();
      await tx.query("insert into public.clients (id, workspace_id, kind, name, status, created_by) values ($1, $2, 'organization', 'Lone Pine LLC', 'lead', $3)", [
        lone,
        firm,
        RACHEL,
      ]);
      // Acme has a matter: the firm keeps every client it has represented.
      await newMatterIn(tx, { client_id: acme });
      const { r } = await one<{ r: { deleted: string[]; refused: { id: string; name: string; reason: string }[] } }>(
        "select public.bulk_delete('client', $1) as r",
        [[acme, lone]],
        tx,
      );
      const gone = (await tx.query<{ id: string }>("select id from public.clients where id = any($1) and deleted_at is not null", [[acme, lone]])).rows;
      const { back } = await one<{ back: unknown }>("select public.bulk_restore('client', $1) as back", [[lone]], tx);
      const live = (await tx.query<{ id: string }>("select id from public.clients where id = $1 and deleted_at is null", [lone])).rows.length;
      return { r, gone, back, live, lone };
    });
    expect(seen.r.deleted).toEqual([seen.lone]);
    expect(seen.r.refused).toEqual([{ id: acme, name: "Acme Corp", reason: "has_matters" }]);
    expect(seen.gone).toEqual([{ id: seen.lone }]);
    expect(seen.back).toEqual({ restored: [seen.lone], refused: [] });
    expect(seen.live).toBe(1);
  });

  it("bulk_restore brings back what it can and says what stays deleted", async () => {
    // Deleted 100 days ago: past the 90 days a deleted record can come back.
    const old = await newMatter({ deleted_at: new Date(Date.now() - 100 * 86_400_000).toISOString(), deleted_by: RACHEL });
    const seen = await asUser(db, RACHEL, async (tx) => {
      const later = await newMatterIn(tx);
      const { r } = await one<{ r: { deleted: string[] } }>("select public.bulk_delete('matter', $1) as r", [[old, later]], tx);
      const { back } = await one<{ back: unknown }>("select public.bulk_restore('matter', $1) as back", [[old, later]], tx);
      return { r, back, later };
    });
    expect(seen.r.deleted).toEqual([seen.later]);
    expect(seen.back).toEqual({ restored: [seen.later], refused: [{ id: old, reason: "restore_expired" }] });
  });

  it("another firm's ids change nothing", async () => {
    const seen = await asUser(db, OUTSIDER, async (tx) => {
      const updated = (await one<{ r: Changes }>(`select public.bulk_update('client', $1, 'status', '"former"') as r`, [[acme, quiet, theirs]], tx)).r;
      const deleted = (await one<{ r: { deleted: string[] } }>("select public.bulk_delete('client', $1) as r", [[acme, quiet]], tx)).r;
      return { updated, deleted };
    });
    expect(seen.updated.changed.map((c) => c.id)).toEqual([theirs]);
    expect(seen.updated.unchanged).toBe(2);
    expect(seen.deleted.deleted).toEqual([]);
    const ours = (await db.query<{ status: string; deleted_at: string | null }>("select status, deleted_at from public.clients where id = any($1)", [[acme, quiet]])).rows;
    expect(ours.every((c) => c.status !== "former" && c.deleted_at === null)).toBe(true);
  });
});

/** A matter at the firm, made inside a test's transaction. */
async function newMatterIn(tx: TestTx, fields: Record<string, unknown> = {}): Promise<string> {
  numbered += 1;
  const row: Record<string, unknown> = {
    workspace_id: firm,
    client_id: acme,
    number: `2026-${String(numbered).padStart(4, "0")}`,
    name: `Matter ${numbered}`,
    lead_id: RACHEL,
    created_by: RACHEL,
    ...fields,
  };
  // As a member, the id comes first: the walls can't read a new row back in the statement that adds it.
  row.id = randomUUID();
  const keys = Object.keys(row);
  await tx.query(`insert into public.matters (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(row));
  return row.id as string;
}
