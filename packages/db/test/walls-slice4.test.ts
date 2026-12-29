import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M1 Clients and matters, slice 4, behind a wall (the #17 review's C1 and I1): segments, the index views'
 * new facts and the bulk functions keep a walled record from anyone off its team, answering for it as for
 * a record that doesn't exist. Hale & Ortiz LLP is synthetic; every name is invented.
 *
 * Priya is on the walled Falcon matter. Its client, Falcon Aerospace, has no other matter; Ada Verse is an
 * adverse party on it and nowhere else; Bo Lane is a witness on Acme's open matter and an adverse party on
 * Falcon. Dev is an attorney off the wall.
 */
const RACHEL = "00000000-0000-4000-8000-0000000004d1"; // owner, off the wall: walls bind owners too
const PRIYA = "00000000-0000-4000-8000-0000000004d3"; // attorney, on the wall
const DEV = "00000000-0000-4000-8000-0000000004d4"; // attorney, off the wall

let db: TestPg;
let firm: string;
let acme: string;
let falconClient: string;
let acmeMatter: string;
let falcon: string;
let ada: string;
let bo: string;
const segs: Record<"client" | "person" | "matter", string> = { client: "", person: "", matter: "" };
const MISSING = randomUUID();

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[]) => (await one<{ id: string }>(sql, params)).id;

/** Runs a write that should be refused, in a savepoint so the test's transaction carries on, and returns its code. */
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

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney')", [firm, PRIYA, DEV]);

  const client = (name: string) =>
    id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id", [firm, name, RACHEL]);
  acme = await client("Acme Supply Co");
  falconClient = await client("Falcon Aerospace");
  acmeMatter = await id(
    `insert into public.matters (workspace_id, client_id, name, access, status, practice_area, conflicts_status, conflicts_checked_at, engagement_status, created_by)
     values ($1, $2, 'Acme supply dispute', 'open', 'open', 'Litigation', 'cleared', '2026-12-01T15:00:00Z', 'signed', $3) returning id`,
    [firm, acme, RACHEL],
  );
  // The walled matter is Priya's (its creator leads its team); a second walled matter of Acme's is hers too.
  falcon = await id(
    "insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Falcon acquisition', 'walled', 'Corporate', $3) returning id",
    [firm, falconClient, PRIYA],
  );
  await db.query("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Acme internal review', 'walled', 'Employment', $3)", [
    firm,
    acme,
    PRIYA,
  ]);
  const person = (first: string, last: string) =>
    id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, $2, $3, $4) returning id", [firm, first, last, RACHEL]);
  ada = await person("Ada", "Verse");
  bo = await person("Bo", "Lane");
  await db.query(
    `insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values
       ($1, $2, 'adverse_party', $4, $6), ($1, $2, 'adverse_party', $5, $6), ($1, $3, 'witness', $5, $6)`,
    [firm, falcon, acmeMatter, ada, bo, RACHEL],
  );

  // Priya puts walled and open records in the firm's segments.
  for (const object of ["client", "person", "matter"] as const) {
    segs[object] = await id("insert into public.segments (workspace_id, object, name, created_by) values ($1, $2, $3, $4) returning id", [
      firm,
      object,
      `Q4 ${object} review`,
      PRIYA,
    ]);
  }
  for (const [object, ids] of [
    ["client", [acme, falconClient]],
    ["person", [ada, bo]],
    ["matter", [acmeMatter, falcon]],
  ] as const) {
    for (const record of ids) {
      await db.query("insert into public.segment_members (segment_id, workspace_id, record_id, added_by) values ($1, $2, $3, $4)", [segs[object], firm, record, PRIYA]);
    }
  }
}, 60_000);

const members = (tx: TestTx) =>
  tx.query<{ record_id: string }>("select record_id from public.segment_members where workspace_id = $1 order by record_id", [firm]).then((r) => r.rows.map((x) => x.record_id));

describe("segments behind a wall", () => {
  it("someone off the wall sees no walled member, and the segments count only what they may read", async () => {
    const count = (tx: TestTx, view: string, seg: string) =>
      one<{ n: number }>(`select count(*)::int as n from public.${view} where workspace_id = $1 and segment_ids @> array[$2::uuid]`, [firm, seg], tx).then((r) => r.n);
    const seen = (user: string) =>
      asUser(db, user, async (tx) => ({
        members: await members(tx),
        clients: await count(tx, "client_index", segs.client),
        people: await count(tx, "person_index", segs.person),
        matters: await count(tx, "matter_index", segs.matter),
        // Asked directly, the helper answers only what reading the record would.
        direct: (await one<{ a: boolean }>("select private.can_see_segment_member($1, $2) as a", [segs.matter, falcon], tx)).a,
      }));
    expect(await seen(DEV)).toEqual({ members: [acme, acmeMatter, bo].sort(), clients: 1, people: 1, matters: 1, direct: false });
    expect(await seen(PRIYA)).toEqual({ members: [acme, falconClient, acmeMatter, falcon, ada, bo].sort(), clients: 2, people: 2, matters: 2, direct: true });
  });

  it("someone off the wall can't take a walled record out, and is answered as for a missing one", async () => {
    const got = await asUser(db, DEV, async (tx) => {
      const remove = async (seg: string, ids: string[]) => (await one<{ ids: string[] }>("select public.remove_segment_members($1, $2) as ids", [seg, ids], tx)).ids;
      const out = {
        walled: await remove(segs.matter, [falcon]),
        missing: await remove(segs.matter, [MISSING]),
        walledPerson: await remove(segs.person, [ada]),
        addWalled: await refused(tx, () => tx.query("select public.add_segment_members($1, $2)", [segs.client, [falconClient]])),
        addMissing: await refused(tx, () => tx.query("select public.add_segment_members($1, $2)", [segs.client, [MISSING]])),
        deleted: (await tx.query("delete from public.segment_members where segment_id = $1", [segs.client])).affectedRows,
      };
      return out;
    });
    expect(got).toEqual({ walled: [], missing: [], walledPerson: [], addWalled: "23514", addMissing: "23514", deleted: 1 });
    // The walled members are still there for the team.
    expect(await asUser(db, PRIYA, members)).toEqual(expect.arrayContaining([falcon, ada, falconClient]));
  });

  it("adding or taking out members leaves the segment's own date alone", async () => {
    const before = (await one<{ at: string }>("select updated_at::text as at from public.segments where id = $1", [segs.matter])).at;
    const after = await asUser(db, PRIYA, async (tx) => {
      await tx.query("select public.remove_segment_members($1, $2)", [segs.matter, [falcon]]);
      await tx.query("select public.add_segment_members($1, $2)", [segs.matter, [falcon]]);
      return (await one<{ at: string }>("select updated_at::text as at from public.segments where id = $1", [segs.matter], tx)).at;
    });
    expect(after).toBe(before);
  });

  it("the date the Segments page shows moves for an addition only for those who can see what was added", async () => {
    // The Segments page's own expression (apps/web/src/server/crm/segments.ts).
    const shown = `select greatest(s.updated_at, (select max(m.added_at) from public.segment_members m where m.segment_id = s.id))::text as at
                   from public.segments s where s.id = $1`;
    // What it says without Falcon in it, read by the server, which every row is visible to.
    const without = (
      await one<{ at: string }>(
        `select greatest(s.updated_at, (select max(m.added_at) from public.segment_members m where m.segment_id = s.id and m.record_id <> $2))::text as at
         from public.segments s where s.id = $1`,
        [segs.matter, falcon],
      )
    ).at;
    const got = await asUser(db, PRIYA, async (tx) => {
      await tx.query("select public.remove_segment_members($1, $2)", [segs.matter, [falcon]]);
      await tx.query("select public.add_segment_members($1, $2)", [segs.matter, [falcon]]);
      const added = (await one<{ at: string }>("select now()::text as at", [], tx)).at;
      const priya = (await one<{ at: string }>(shown, [segs.matter], tx)).at;
      // Dev reads it in the same transaction, with Priya's addition in place.
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [DEV]);
      const dev = (await one<{ at: string }>(shown, [segs.matter], tx)).at;
      return { added, priya, dev };
    });
    expect(got.priya).toBe(got.added);
    expect(got.dev).toBe(without);
    expect(got.dev).not.toBe(got.added);
  });
});

describe("filters behind a wall", () => {
  it("a client's matter facts and a person's party roles leave out walled matters", async () => {
    const facts = (user: string) =>
      asUser(db, user, async (tx) => ({
        clients: (
          await tx.query<{ name: string; matter_kinds: string[]; matter_statuses: string[]; matter_practices: string[] }>(
            "select name, matter_kinds, matter_statuses, matter_practices from public.client_index where workspace_id = $1 order by name",
            [firm],
          )
        ).rows,
        adverse: (
          await tx.query<{ name: string }>("select name from public.person_index where workspace_id = $1 and party_roles @> '{adverse_party}' order by name", [firm])
        ).rows.map((r) => r.name),
        bo: (await one<{ party_roles: string[] }>("select party_roles from public.person_index where id = $1", [bo], tx))?.party_roles ?? null,
      }));
    expect(await facts(DEV)).toEqual({
      clients: [{ name: "Acme Supply Co", matter_kinds: ["open|litigation"], matter_statuses: ["open"], matter_practices: ["litigation"] }],
      adverse: [],
      bo: ["witness"],
    });
    const team = await facts(PRIYA);
    expect(team.clients.map((c) => c.name)).toEqual(["Acme Supply Co", "Falcon Aerospace"]);
    expect(team.clients[0]!.matter_practices).toEqual(["employment", "litigation"]);
    expect(team.adverse).toEqual(["Ada Verse", "Bo Lane"]);
    expect(team.bo).toEqual(["adverse_party", "witness"]);
  });
});

describe("bulk work behind a wall", () => {
  it("a walled id is answered as a missing one: unchanged, skipped, ignored", async () => {
    const run = (ids: string[]) =>
      asUser(db, DEV, async (tx) => {
        const call = async (sql: string, params: unknown[]) => (await one<{ r: unknown }>(sql, params, tx)).r;
        return {
          update: await call("select public.bulk_update('client', $1, 'status', '\"lead\"') as r", [ids]),
          revert: await call("select public.bulk_revert('client', 'status', '\"lead\"', $1) as r", [JSON.stringify(ids.map((id) => ({ id, before: "client" })))]),
          deleted: await call("select public.bulk_delete('matter', $1) as r", [ids]),
          restored: await call("select public.bulk_restore('matter', $1) as r", [ids]),
        };
      });
    const walled = await run([falconClient, falcon]);
    expect(walled).toEqual(await run([MISSING, randomUUID()]));
    expect(walled.update).toEqual({ changed: [], unchanged: 2 });
    expect(walled.revert).toEqual({ reverted: 0, skipped: 2, kept: 0 });
    expect(walled.deleted).toEqual({ deleted: [], refused: [] });
    expect(walled.restored).toEqual({ restored: [], refused: [] });
    expect(await one<{ status: string }>("select status::text as status from public.clients where id = $1", [falconClient])).toEqual({ status: "client" });
  });
});
