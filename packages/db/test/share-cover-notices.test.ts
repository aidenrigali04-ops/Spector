import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createTestDbBefore, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Whoever is given a share or a cover is told (firm setup, slice 4b; 20261228001018): a share by whoever shared it, for as
 * long as it stands, and a cover by whoever set it up, naming no matter. Hale & Ortiz LLP is synthetic.
 */
const RACHEL = "00000000-0000-4000-8000-0000000013a1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000013a2"; // paralegal, given shares
const SAM = "00000000-0000-4000-8000-0000000013a3"; // attorney, who leads every matter
const ALEX = "00000000-0000-4000-8000-0000000013a4"; // admin
const LENA = "00000000-0000-4000-8000-0000000013a5"; // attorney, who covers
const NAMES = new Map([[RACHEL, "Rachel"], [PRIYA, "Priya"], [SAM, "Sam"], [ALEX, "Alex"], [LENA, "Lena"]]);
const DAY = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

type Firm = { pg: TestPg; ws: string };
let main: Firm;
let n = 0;

const one = async <T>(sql: string, params: unknown[] = [], on: Queryable = main.pg) => (await on.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = <T>(who: string, sql: string, params: unknown[] = [], on: Firm = main) => testSpectorDb(on.pg).asMember(who, (tx) => one<T>(sql, params, tx));

async function firmIn(pg: TestPg): Promise<Firm> {
  for (const [user, name] of NAMES) await createUser(pg, user, `${name.toLowerCase()}@haleortiz.example`);
  const ws = await one<string>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id as v", [RACHEL], pg);
  await pg.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney'), ($1, $4, 'admin'), ($1, $5, 'attorney')",
    [ws, PRIYA, SAM, ALEX, LENA],
  );
  return { pg, ws };
}
const client = (on: Firm = main) =>
  one<string>("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', $2, $3) returning id as v", [on.ws, `Client ${++n}`, RACHEL], on.pg);
/** A matter Sam leads, on their own, which its team opens. */
async function matter(of?: string, on: Firm = main) {
  return one<string>("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, $3, 'team', $4, $4) returning id as v", [on.ws, of ?? (await client(on)), `Matter ${++n}`, SAM], on.pg);
}
const share = (m: string, who = PRIYA, by = SAM, until: string | null = null, on: Firm = main) => as<string>(by, "select public.share_matter($1, $2, $3::timestamptz) as v", [m, who, until], on);
const cover = (m: string, by = SAM, who = LENA, starts: string | null = null, on: Firm = main) =>
  as<string>(by, "select public.grant_cover($1, $2, $3::uuid[], $4::timestamptz, '{tasks}', $5::timestamptz) as v", [SAM, who, [m], inDays(9), starts], on);

/** The notices of a share or a cover, whoever's they are. */
async function told(column: "access_grant_id" | "cover_id", id: string, on: Firm = main) {
  const { rows } = await on.pg.query<{ user_id: string; kind: string; object: string | null; record_id: string | null; actor_id: string; unread: boolean }>(
    `select user_id, kind, object, record_id, actor_id, read_at is null as unread from public.notifications where ${column} = $1`,
    [id],
  );
  return rows.map((r) => ({ who: NAMES.get(r.user_id)!, kind: r.kind, object: r.object, record: r.record_id, by: NAMES.get(r.actor_id), unread: r.unread })).sort((a, b) => a.who.localeCompare(b.who));
}
/** How many notices a member can read, of a kind and about a record. */
const reads = (who: string, kind: string, record: string) => as<number>(who, "select count(*)::int as v from public.notifications where kind = $1 and record_id = $2", [kind, record]);
const assignments = (who: string, on: boolean) =>
  main.pg.query(
    "insert into public.notification_preferences (workspace_id, user_id, assignments) values ($1, $2, $3) on conflict (workspace_id, user_id) do update set assignments = excluded.assignments",
    [main.ws, who, on],
  );

beforeAll(async () => {
  main = await firmIn(await createTestDb());
}, 120_000);

describe("a share", () => {
  it("of a matter reaches whoever it's given to, from whoever shared it", async () => {
    const m = await matter();
    const id = await share(m);
    expect(await told("access_grant_id", id)).toEqual([{ who: "Priya", kind: "share", object: "matter", record: m, by: "Sam", unread: true }]);
    expect(await reads(PRIYA, "share", m)).toBe(1);
    expect(await reads(SAM, "share", m)).toBe(0);
  });

  it("of a client's matters names the client", async () => {
    const c = await client();
    await matter(c);
    const id = await as<string>(RACHEL, "select public.share_client($1, $2) as v", [c, PRIYA]);
    expect(await told("access_grant_id", id)).toEqual([{ who: "Priya", kind: "share", object: "client", record: c, by: "Rachel", unread: true }]);
    expect(await reads(PRIYA, "share", c)).toBe(1);
  });

  it("tells nobody of one they gave themselves, or with assignments turned off", async () => {
    expect(await told("access_grant_id", await share(await matter(), ALEX, ALEX))).toEqual([]);
    await assignments(PRIYA, false);
    const quiet = await share(await matter());
    await assignments(PRIYA, true);
    expect(await told("access_grant_id", quiet)).toEqual([]);
  });

  it("that replaces another brings its own notice, and one that's ended leaves none", async () => {
    const m = await matter();
    const first = await share(m, PRIYA, SAM, inDays(3));
    const longer = await share(m, PRIYA, SAM, inDays(30));
    expect(await told("access_grant_id", first)).toEqual([]);
    expect(await told("access_grant_id", longer)).toHaveLength(1);
    await as(SAM, "select public.revoke_access_grant($1) as v", [longer]);
    expect(await told("access_grant_id", longer)).toEqual([]);
  });

  it("that answers a request is told once, as its answer", async () => {
    const m = await matter();
    await as(PRIYA, "select public.request_matter_access($1) as v", [m]);
    const request = await one<string>("select id as v from public.access_requests where matter_id = $1", [m]);
    expect(await as(SAM, "select public.decide_access_request($1, true) as v", [request])).toBe("shared");
    const { rows } = await main.pg.query("select kind from public.notifications where user_id = $1 and record_id = $2", [PRIYA, m]);
    expect(rows).toEqual([{ kind: "access_answer" }]);
  });

  it("is told once to someone who asked, when a colleague had shared it before the answer", async () => {
    // One shared as itself and declined, one with the client's matters, and one that's the whole firm's by the time it's approved.
    const c = await client();
    const [itself, withClient, whole] = [await matter(), await matter(c), await matter()];
    for (const m of [itself, withClient, whole]) await as(PRIYA, "select public.request_matter_access($1) as v", [m]);
    const given = [await share(itself, PRIYA, RACHEL, inDays(40)), await as<string>(RACHEL, "select public.share_client($1, $2) as v", [c, PRIYA]), await share(whole, PRIYA, RACHEL)];
    await main.pg.query("update public.matters set access = 'open' where id = $1", [whole]);
    const answers = [];
    for (const m of [itself, withClient, whole]) {
      const request = await one<string>("select id as v from public.access_requests where matter_id = $1", [m]);
      answers.push(await as(SAM, "select public.decide_access_request($1, $2) as v", [request, m === whole]));
    }
    expect(answers).toEqual(["declined", "declined", "already"]);
    for (const id of given) expect(await told("access_grant_id", id)).toMatchObject([{ who: "Priya", by: "Rachel", unread: true }]);
    const { rows } = await main.pg.query("select record_id from public.notifications where user_id = $1 and kind = 'access_answer' and record_id = any ($2)", [PRIYA, [itself, withClient, whole]]);
    expect(rows).toEqual([]);
  });

  it("that has run out isn't taken for the answer to somebody who asked again", async () => {
    const m = await matter();
    const id = await share(m, PRIYA, RACHEL, inDays(3));
    await main.pg.query("update public.access_grants set created_at = created_at - interval '9 days', ends_at = now() - interval '1 day' where id = $1", [id]);
    await as(PRIYA, "select public.request_matter_access($1) as v", [m]);
    const request = await one<string>("select id as v from public.access_requests where matter_id = $1", [m]);
    // Open to the whole firm by the time it's approved, so the request itself gives them nothing.
    await main.pg.query("update public.matters set access = 'open' where id = $1", [m]);
    expect(await as(SAM, "select public.decide_access_request($1, true) as v", [request])).toBe("already");
    const { rows } = await main.pg.query("select kind, record_id from public.notifications where access_request_id = $1 and user_id = $2", [request, PRIYA]);
    expect(rows).toEqual([{ kind: "access_answer", record_id: m }]);
  });

  it("of a client that's walled off still leaves its answer: the share doesn't open the matter", async () => {
    const c = await client();
    const [walled] = [await matter(c), await matter(c)];
    await main.pg.query("update public.matters set access = 'walled' where id = $1", [walled]);
    await as(PRIYA, "select public.request_matter_access($1) as v", [walled]);
    await as(RACHEL, "select public.share_client($1, $2) as v", [c, PRIYA]);
    const request = await one<string>("select id as v from public.access_requests where matter_id = $1", [walled]);
    expect(await as(SAM, "select public.decide_access_request($1, false) as v", [request])).toBe("declined");
    const { rows } = await main.pg.query("select kind, record_id from public.notifications where access_request_id = $1 and user_id = $2", [request, PRIYA]);
    expect(rows).toEqual([{ kind: "access_answer", record_id: null }]);
  });

  it("isn't news again when a merge keeps it on the matters that moved, unless it wasn't read yet", async () => {
    for (const read of [true, false]) {
      const [kept, gone] = [await client(), await client()];
      const [m, whole] = [await matter(gone), await matter(gone)];
      await main.pg.query("update public.matters set access = 'open' where id = $1", [whole]);
      const id = await as<string>(RACHEL, "select public.share_client($1, $2, $3::timestamptz) as v", [gone, PRIYA, inDays(20)]);
      await main.pg.query("update public.access_grants set created_at = created_at - interval '1 day' where id = $1", [id]);
      await main.pg.query("update public.workspace_members set created_at = created_at - interval '2 days' where user_id = $1", [PRIYA]);
      if (read) await main.pg.query("update public.notifications set read_at = now() where access_grant_id = $1", [id]);
      await as(RACHEL, "select public.merge_records('client', $1, $2) as v", [kept, gone]);
      const moved = await one<string>("select id as v from public.access_grants where matter_id = $1 and grantee_id = $2 and revoked_at is null", [m, PRIYA]);
      expect(moved).toBeTruthy();
      expect(await told("access_grant_id", moved)).toEqual(read ? [] : [{ who: "Priya", kind: "share", object: "matter", record: m, by: "Rachel", unread: true }]);
      expect(await told("access_grant_id", id)).toEqual([]);
      // One that's open to the whole firm is no news either way.
      expect(await reads(PRIYA, "share", whole)).toBe(0);
      // Nor does what they were told of the merged client say they were given the kept one's matters.
      expect(await reads(PRIYA, "share", kept)).toBe(0);
    }
  });
});

describe("a cover", () => {
  it("reaches whoever covers, from the colleague who set it up, and names no matter", async () => {
    const m = await matter();
    const id = await cover(m, SAM, LENA, inDays(2));
    expect(await told("cover_id", id)).toEqual([{ who: "Lena", kind: "cover", object: null, record: null, by: "Sam", unread: true }]);
    // They can read it before it starts, though the matter isn't theirs to open yet.
    expect(await as(LENA, "select count(*)::int as v from public.notifications where cover_id = $1", [id])).toBe(1);
    expect(await as(LENA, "select count(*)::int as v from public.matters where id = $1", [m])).toBe(0);
  });

  it("set up by somebody else reaches both, and only the colleague when it's whoever covers", async () => {
    const both = await told("cover_id", await cover(await matter(), ALEX));
    expect(both.map((t) => [t.who, t.by])).toEqual([["Lena", "Alex"], ["Sam", "Alex"]]);
    const own = await told("cover_id", await cover(await matter(), ALEX, ALEX));
    expect(own.map((t) => [t.who, t.by])).toEqual([["Sam", "Alex"]]);
  });

  it("tells nobody who turned assignments off", async () => {
    await assignments(SAM, false);
    const id = await cover(await matter(), ALEX);
    await assignments(SAM, true);
    expect((await told("cover_id", id)).map((t) => t.who)).toEqual(["Lena"]);
  });

  it("is read once it's ended early, or has run out", async () => {
    const [early, over] = [await cover(await matter()), await cover(await matter())];
    await as(SAM, "select public.end_cover($1) as v", [early]);
    expect(await told("cover_id", early)).toMatchObject([{ who: "Lena", unread: false }]);
    await main.pg.query("update public.covers set starts_at = starts_at - interval '30 days', expires_at = now() - interval '1 second' where id = $1", [over]);
    expect(await told("cover_id", over)).toMatchObject([{ who: "Lena", unread: true }]);
    await as(PRIYA, "select public.settle_covers($1) as v", [main.ws]);
    expect(await told("cover_id", over)).toMatchObject([{ who: "Lena", unread: false }]);
  });
});

describe("what stood before", () => {
  it("tells nobody, and ends as it would have", async () => {
    const { db: old, applyRest } = await createTestDbBefore("20261228001018_told_of_shares_and_covers.sql");
    try {
      const then = await firmIn(old);
      const [m, covered] = [await matter(undefined, then), await matter(undefined, then)];
      const [shared, covering] = [await share(m, PRIYA, SAM, null, then), await cover(covered, SAM, LENA, null, then)];
      await applyRest();
      const kinds = "select count(*)::int as v from public.notifications where kind in ('share', 'cover')";
      expect(await one(kinds, [], old)).toBe(0);
      await as(SAM, "select public.revoke_access_grant($1) as v", [shared], then);
      await as(SAM, "select public.end_cover($1) as v", [covering], then);
      expect(await one(kinds, [], old)).toBe(0);
    } finally {
      await old.close();
    }
  }, 120_000);
});
