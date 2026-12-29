import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * The four checks behind every read of a matter or a client, in plpgsql since 20261228000546 so that each keeps its
 * plan. What they allow is tested where it was decided (matter-access, matter-cover, access-shares, merge); here, that
 * each still answers through a cover, a share, a wall and a merge, and that two covers ending together always give the
 * same one. Hale & Ortiz LLP is synthetic.
 */
const RACHEL = "00000000-0000-4000-8000-0000000009c1"; // owner, leads every matter
const SAM = "00000000-0000-4000-8000-0000000009c2"; // attorney, on none of them
const ALEX = "00000000-0000-4000-8000-0000000009c3"; // admin
const CHECKS = ["live_cover", "live_grant", "can_read_matter", "can_read_client"];

let db: TestPg;
let firm: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  return (await on.query<{ v: T }>(sql, params)).rows[0]!.v;
}
const as = <T>(who: string, sql: string, params: unknown[] = []) => testSpectorDb(db).asMember(who, (tx: Queryable) => one<T>(sql, params, tx));
const matterReadBy = (who: string, id: string) => as<boolean>(who, "select private.can_read_matter($1) as v", [id]);
const clientReadBy = (who: string, id: string) => as<boolean>(who, "select private.can_read_client($1) as v", [id]);

const client = (name: string) => one<string>("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', $2, $3) returning id as v", [firm, name, RACHEL]);
let n = 0;
const matter = (of: string, access: string) =>
  one<string>("insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, $3, $4, $5, $6, $6) returning id as v", [firm, of, `C-${++n}`, `Matter ${n}`, access, RACHEL]);
const cover = (principal: string, matters: string[], actions: string[], until: string) =>
  as<string>(RACHEL, "select public.grant_cover($1, $2, $3::uuid[], $4::timestamptz, $5::text[], null, 'return') as v", [principal, SAM, matters, until, actions]);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  await createUser(db, ALEX, "alex.kim@haleortiz.example");
  firm = await one<string>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id as v", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role, created_at) values ($1, $2, 'attorney', now() - interval '1 year'), ($1, $3, 'admin', now() - interval '1 year')", [firm, SAM, ALEX]);
});

describe("the checks behind every read of a matter or a client", () => {
  it("keep their plans, and are nobody's but the firm's to ask", async () => {
    const { rows } = await db.query<{ name: string }>(
      `select p.proname as name, l.lanname as language, p.provolatile as changes, p.prosecdef as definer, p.proconfig as set,
              has_function_privilege('authenticated', p.oid, 'execute') as members, has_function_privilege('anon', p.oid, 'execute') as visitors
       from pg_proc p join pg_language l on l.oid = p.prolang
       where p.pronamespace = 'private'::regnamespace and p.proname = any ($1) order by array_position($1, p.proname::text)`,
      [CHECKS],
    );
    expect(rows).toEqual(CHECKS.map((name) => ({ name, language: "plpgsql", changes: "s", definer: true, set: ['search_path=""'], members: true, visitors: false })));
  });

  it("answer through the firm, a team, a wall, a cover and a share", async () => {
    const [none, acme] = [await client("No Matters Yet"), await client("Acme Corp")];
    expect(await clientReadBy(SAM, none)).toBe(true);
    const [open, team, walled] = [await matter(await client("Open Door"), "open"), await matter(acme, "team"), await matter(acme, "walled")];
    expect([await matterReadBy(SAM, open), await matterReadBy(SAM, team), await matterReadBy(SAM, walled), await clientReadBy(SAM, acme)]).toEqual([true, false, false, false]);
    // An admin reads a team's, and no wall.
    expect([await matterReadBy(ALEX, team), await matterReadBy(ALEX, walled)]).toEqual([true, false]);

    const until = new Date(Date.now() + 86_400_000).toISOString();
    const covering = await cover(RACHEL, [team], ["tasks"], until);
    expect(await as(SAM, "select private.live_cover($1, $2) as v", [team, SAM])).toBe(covering);
    expect([await matterReadBy(SAM, team), await matterReadBy(SAM, walled), await clientReadBy(SAM, acme)]).toEqual([true, false, true]);
    await db.query("update public.covers set starts_at = starts_at - interval '3 days', expires_at = now() - interval '1 second' where id = $1", [covering]);
    expect([await matterReadBy(SAM, team), await clientReadBy(SAM, acme)]).toEqual([false, false]);

    // A share of the client opens its team matters, later ones too, and never the walled one.
    const share = await as<string>(RACHEL, "select public.share_client($1, $2) as v", [acme, SAM]);
    const later = await matter(acme, "team");
    expect([await matterReadBy(SAM, team), await matterReadBy(SAM, later), await matterReadBy(SAM, walled), await clientReadBy(SAM, acme)]).toEqual([true, true, false, true]);
    await db.query("update public.access_grants set created_at = now() - interval '2 days', ends_at = now() - interval '1 second' where id = $1", [share]);
    expect([await matterReadBy(SAM, team), await matterReadBy(SAM, later), await clientReadBy(SAM, acme)]).toEqual([false, false, false]);
    await as(RACHEL, "select public.share_matter($1, $2) as v", [later, SAM]);
    expect([await matterReadBy(SAM, team), await matterReadBy(SAM, later), await clientReadBy(SAM, acme)]).toEqual([false, true, true]);
  });

  it("show a merged client to whoever sees the one it went into", async () => {
    const [kept, gone] = [await client("Harbor Freight Inc."), await client("Harbor Freight")];
    const m = await matter(gone, "team");
    await as(RACHEL, "select public.merge_records('client', $1, $2) as v", [kept, gone]);
    expect(await one("select client_id as v from public.matters where id = $1", [m])).toBe(kept);
    // Without the merge it would be a client with no matter, which the whole firm sees.
    expect([await clientReadBy(SAM, gone), await clientReadBy(SAM, kept), await clientReadBy(RACHEL, gone)]).toEqual([false, false, true]);
    await as(RACHEL, "select public.share_matter($1, $2) as v", [m, SAM]);
    expect([await clientReadBy(SAM, gone), await clientReadBy(SAM, kept)]).toEqual([true, true]);
  });

  it("name the same one of two covers that end together, whichever was made or changed last", async () => {
    const m = await matter(await client("Two Covers LLC"), "team");
    await db.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4) on conflict do nothing", [m, firm, ALEX, RACHEL]);
    // Covers end with a day, so two of the same matter often do at the same moment. These allow different things.
    const until = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const both = [await cover(RACHEL, [m], ["tasks"], until), await cover(ALEX, [m], ["activity"], until)];
    const first = both.toSorted()[0];
    const named = () => as(SAM, "select private.live_cover($1, $2) as v", [m, SAM]);
    expect(await named()).toBe(first);
    for (const id of both) {
      await db.query("update public.covers set note = 'Back on Monday' where id = $1", [id]);
      expect(await named()).toBe(first);
    }
    // The one that ends last comes before any.
    const longer = both.find((id) => id !== first)!;
    await db.query("update public.covers set expires_at = expires_at + interval '1 hour' where id = $1", [longer]);
    expect(await named()).toBe(longer);
    expect(await matterReadBy(SAM, m)).toBe(true);
  });
});
