import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Shares and access requests (firm setup, slice 4): a share opens a team-only matter until its end date; a client
 * share covers its team-only matters, later ones too, never a walled one; asking never says whether a matter exists
 * or which matters a conflict search found; the lead approves or declines once. Hale & Ortiz LLP is synthetic.
 */
const RACHEL = "00000000-0000-4000-8000-0000000008a1"; // owner, creates (and leads) every matter
const PRIYA = "00000000-0000-4000-8000-0000000008a2"; // paralegal
const SAM = "00000000-0000-4000-8000-0000000008a3"; // attorney
const ALEX = "00000000-0000-4000-8000-0000000008a4"; // admin
const OMAR = "00000000-0000-4000-8000-0000000008a5"; // another firm's owner

let db: TestPg;
let firm: string;
let otherFirm: string;
let acme: string;
let beta: string;
let teamMatter: string;
let walledMatter: string;
let openMatter: string;
let betaMatter: string;
let otherMatter: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => testSpectorDb(db).asMember(user, fn);
const call = <T>(user: string, sql: string, params: unknown[] = []) =>
  asUser(user, (tx) => one<{ r: T }>(`select ${sql} as r`, params, tx)).then((x) => x.r);
const reads = (user: string, matter: string) =>
  asUser(user, (tx) => tx.query("select id from public.matters where id = $1", [matter])).then((r) => r.rows.length === 1);
async function refused(p: Promise<unknown>): Promise<Error & { code?: string; hint?: string }> {
  return p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: Error & { code?: string; hint?: string }) => e,
  );
}
const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();

async function matter(ws: string, client: string, number: string, name: string, access: string, by = RACHEL) {
  return (
    await one<{ id: string }>(
      "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, $3, $4, $5, $6, $6) returning id",
      [ws, client, number, name, access, by],
    )
  ).id;
}

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  await createUser(db, ALEX, "alex.kim@haleortiz.example");
  await createUser(db, OMAR, "omar.diaz@otherfirm.example");
  firm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL])).id;
  otherFirm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Other Firm LLP', $1) returning id", [OMAR])).id;
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney'), ($1, $4, 'admin')",
    [firm, PRIYA, SAM, ALEX],
  );
  const client = async (ws: string, name: string, by: string) =>
    (await one<{ id: string }>("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', $2, $3) returning id", [ws, name, by])).id;
  acme = await client(firm, "Acme Corp", RACHEL);
  beta = await client(firm, "Beta Freight LLC", RACHEL);
  teamMatter = await matter(firm, acme, "4101.001", "Acme supply dispute", "team");
  walledMatter = await matter(firm, acme, "4101.002", "Acme board inquiry", "walled");
  openMatter = await matter(firm, acme, "4101.003", "Acme lease renewal", "open");
  betaMatter = await matter(firm, beta, "4102.001", "Beta freight claim", "team");
  const other = await client(otherFirm, "Gamma Inc", OMAR);
  otherMatter = await matter(otherFirm, other, "9001.001", "Gamma licensing", "team", OMAR);
}, 60_000);

describe("shares", () => {
  it("open a team-only matter until the end date, and not after; a new share replaces the old", async () => {
    expect(await reads(PRIYA, teamMatter)).toBe(false);
    const first = await call<string>(RACHEL, "public.share_matter($1, $2, $3::timestamptz, $4)", [teamMatter, PRIYA, inAnHour(), "Covering the filing"]);
    expect(await reads(PRIYA, teamMatter)).toBe(true);
    // Its client follows: a client is readable through a matter its member can read.
    expect((await asUser(PRIYA, (tx) => tx.query("select id from public.clients where id = $1", [acme]))).rows).toHaveLength(1);

    // The date passes: nothing runs, and the read stops.
    await db.query("update public.access_grants set created_at = now() - interval '2 days', ends_at = now() - interval '1 minute' where id = $1", [first]);
    expect(await reads(PRIYA, teamMatter)).toBe(false);

    const second = await call<string>(RACHEL, "public.share_matter($1, $2)", [teamMatter, PRIYA]);
    expect(await reads(PRIYA, teamMatter)).toBe(true);
    const rows = await db.query<{ id: string; revoked_at: string | null }>(
      "select id, revoked_at from public.access_grants where matter_id = $1 and grantee_id = $2 order by created_at",
      [teamMatter, PRIYA],
    );
    expect(rows.rows.map((r) => [r.id, r.revoked_at === null])).toEqual([
      [first, false],
      [second, true],
    ]);

    await call(RACHEL, "public.revoke_access_grant($1)", [second]);
    expect(await reads(PRIYA, teamMatter)).toBe(false);
  });

  it("are refused to whoever can't decide, on walled and open matters, outside the firm, and in the past", async () => {
    expect((await refused(call(PRIYA, "public.share_matter($1, $2)", [teamMatter, SAM]))).hint).toBe("access_not_allowed");
    expect((await refused(call(SAM, "public.share_matter($1, $2)", [teamMatter, PRIYA]))).hint).toBe("access_not_allowed");
    expect((await refused(call(RACHEL, "public.share_matter($1, $2)", [walledMatter, PRIYA]))).hint).toBe("access_walled");
    expect((await refused(call(RACHEL, "public.share_matter($1, $2)", [openMatter, PRIYA]))).hint).toBe("access_open");
    expect((await refused(call(RACHEL, "public.share_matter($1, $2)", [teamMatter, OMAR]))).hint).toBe("access_not_member");
    expect((await refused(call(RACHEL, "public.share_matter($1, $2)", [teamMatter, RACHEL]))).hint).toBe("access_on_team");
    expect((await refused(call(RACHEL, "public.share_matter($1, $2, $3::timestamptz)", [teamMatter, PRIYA, "2020-01-01T00:00:00Z"]))).hint).toBe(
      "access_end_past",
    );
    // Another firm's owner can't share this firm's matter, and nobody writes the table by hand.
    expect((await refused(call(OMAR, "public.share_matter($1, $2)", [teamMatter, PRIYA]))).hint).toBe("access_not_allowed");
    const e = await refused(
      asUser(PRIYA, (tx) =>
        tx.query("insert into public.access_grants (workspace_id, grantee_id, matter_id, granted_by) values ($1, $2, $3, $2)", [firm, PRIYA, teamMatter]),
      ),
    );
    expect(e.code).toBe("42501");
    // A share made, then the matter walled: the share stops reading it.
    const g = await call<string>(RACHEL, "public.share_matter($1, $2)", [betaMatter, PRIYA]);
    expect(await reads(PRIYA, betaMatter)).toBe(true);
    const setAccess = (access: string) => asUser(RACHEL, (tx) => tx.query("update public.matters set access = $2 where id = $1", [betaMatter, access]));
    await setAccess("walled");
    expect(await reads(PRIYA, betaMatter)).toBe(false);
    await setAccess("team");
    await call(RACHEL, "public.revoke_access_grant($1)", [g]);
  });

  it("of a client cover its team-only matters, later ones too, never the walled one; only an owner or admin makes one", async () => {
    expect((await refused(call(SAM, "public.share_client($1, $2)", [acme, PRIYA]))).hint).toBe("access_not_allowed");
    const g = await call<string>(ALEX, "public.share_client($1, $2, $3::timestamptz)", [acme, SAM, inAnHour()]);
    expect(await reads(SAM, teamMatter)).toBe(true);
    expect(await reads(SAM, walledMatter)).toBe(false);
    expect(await reads(SAM, betaMatter)).toBe(false);
    const later = await matter(firm, acme, "4101.004", "Acme trademark filing", "team");
    expect(await reads(SAM, later)).toBe(true);
    // Sam reads through the share, but doesn't manage: he can't share it on.
    expect((await refused(call(SAM, "public.share_matter($1, $2)", [later, PRIYA]))).hint).toBe("access_not_allowed");
    // Only whoever granted it, or an owner or admin, ends a client share.
    expect((await refused(call(SAM, "public.revoke_access_grant($1)", [g]))).hint).toBe("access_not_allowed");
    await call(RACHEL, "public.revoke_access_grant($1)", [g]);
    expect(await reads(SAM, teamMatter)).toBe(false);
  });
});

describe("access requests", () => {
  it("never say whether a matter exists; the lead approves once, and the share opens it", async () => {
    await call(PRIYA, "public.request_matter_access($1, $2)", [teamMatter, "I'm drafting the reply brief"]);
    await call(PRIYA, "public.request_matter_access($1)", [teamMatter]);
    await call(PRIYA, "public.request_matter_access($1)", ["00000000-0000-4000-8000-00000000dead"]);
    await call(PRIYA, "public.request_matter_access($1)", [otherMatter]);
    await call(PRIYA, "public.request_matter_access($1)", [openMatter]);
    const mine = await asUser(PRIYA, (tx) =>
      tx.query<{ id: string; matter_id: string; status: string; source: string }>("select id, matter_id, status, source from public.access_requests"),
    );
    expect(mine.rows.map((r) => [r.matter_id, r.status, r.source])).toEqual([[teamMatter, "pending", "link"]]);
    const request = mine.rows[0]!.id;

    // Sam is neither its lead nor an admin: he doesn't see it and can't answer it. Nor can Priya.
    expect((await asUser(SAM, (tx) => tx.query("select id from public.access_requests"))).rows).toHaveLength(0);
    expect((await refused(call(SAM, "public.decide_access_request($1, true)", [request]))).hint).toBe("access_not_allowed");
    expect((await refused(call(PRIYA, "public.decide_access_request($1, true)", [request]))).hint).toBe("access_not_allowed");
    expect((await asUser(RACHEL, (tx) => tx.query("select id from public.access_requests where id = $1", [request]))).rows).toHaveLength(1);

    expect(await call<string>(RACHEL, "public.decide_access_request($1, true, $2::timestamptz)", [request, inAnHour()])).toBe("shared");
    expect(await reads(PRIYA, teamMatter)).toBe(true);
    expect((await refused(call(RACHEL, "public.decide_access_request($1, false)", [request]))).hint).toBe("access_decided");
    const done = await one<{ status: string; outcome: string; grant_id: string | null; decided_by: string }>(
      "select status, outcome, grant_id, decided_by from public.access_requests where id = $1",
      [request],
    );
    expect(done).toMatchObject({ status: "approved", outcome: "shared", decided_by: RACHEL });
    expect(done.grant_id).not.toBeNull();
    await call(RACHEL, "public.revoke_access_grant($1)", [done.grant_id]);
  });

  it("on a walled matter: approving adds them to the team, without an end date; declining opens nothing", async () => {
    await call(SAM, "public.request_matter_access($1)", [walledMatter]);
    await call(PRIYA, "public.request_matter_access($1)", [walledMatter]);
    const pending = await db.query<{ id: string; requester_id: string }>(
      "select id, requester_id from public.access_requests where matter_id = $1 and status = 'pending'",
      [walledMatter],
    );
    const sams = pending.rows.find((r) => r.requester_id === SAM)!.id;
    const priyas = pending.rows.find((r) => r.requester_id === PRIYA)!.id;
    // Alex is an admin but off the wall: walled means the team, admins included.
    expect((await refused(call(ALEX, "public.decide_access_request($1, true)", [sams]))).hint).toBe("access_not_allowed");
    expect((await refused(call(RACHEL, "public.decide_access_request($1, true, $2::timestamptz)", [sams, inAnHour()]))).hint).toBe("access_walled_end");
    expect(await call<string>(RACHEL, "public.decide_access_request($1, true)", [sams])).toBe("team");
    expect(await reads(SAM, walledMatter)).toBe(true);
    expect((await db.query("select role from public.matter_team where matter_id = $1 and user_id = $2", [walledMatter, SAM])).rows).toEqual([{ role: "member" }]);

    expect(await call<string>(RACHEL, "public.decide_access_request($1, false, null, $2)", [priyas, "Screened from this matter"])).toBe("declined");
    expect(await reads(PRIYA, walledMatter)).toBe(false);
    // Priya can take back only her own pending request.
    await call(PRIYA, "public.request_matter_access($1)", [betaMatter]);
    const hers = await one<{ id: string }>("select id from public.access_requests where matter_id = $1 and requester_id = $2 and status = 'pending'", [
      betaMatter,
      PRIYA,
    ]);
    expect((await refused(call(SAM, "public.withdraw_access_request($1)", [hers.id]))).hint).toBe("access_not_allowed");
    await call(PRIYA, "public.withdraw_access_request($1)", [hers.id]);
    expect((await refused(call(PRIYA, "public.withdraw_access_request($1)", [hers.id]))).hint).toBe("access_decided");
  });

  it("from a conflict result ask each hidden matter's lead, and say nothing of which", async () => {
    const searched = await matter(firm, beta, "4102.002", "Beta warehouse lease", "open");
    await db.query(
      `insert into public.conflict_evidence (workspace_id, matter_id, checked_at, kind, record_id, hit_matter_id, source)
       values ($1, $2, now(), 'client', $3::uuid, $4::uuid, jsonb_build_object('as', 'client', 'client_id', $3::text)),
              ($1, $2, now(), 'client', $3::uuid, $5::uuid, jsonb_build_object('as', 'client', 'client_id', $3::text)),
              ($1, $2, now(), 'client', $3::uuid, null, jsonb_build_object('as', 'client', 'client_id', $3::text))`,
      [firm, searched, beta, betaMatter, openMatter],
    );
    await call(PRIYA, "public.request_access_from_conflicts($1, $2)", [searched, "Checking the freight history"]);
    const asked = await db.query<{ matter_id: string; source: string; from_matter_id: string }>(
      "select matter_id, source, from_matter_id from public.access_requests where requester_id = $1 and status = 'pending'",
      [PRIYA],
    );
    expect(asked.rows).toEqual([{ matter_id: betaMatter, source: "conflict", from_matter_id: searched }]);
    // From a matter she can't read: refused, as if it weren't there.
    expect((await refused(call(PRIYA, "public.request_access_from_conflicts($1)", [walledMatter]))).hint).toBe("access_not_allowed");
  });
});

describe("leaving the firm", () => {
  it("ends every share at once, and someone invited back starts with none", async () => {
    const DANA = "00000000-0000-4000-8000-0000000008a6";
    await createUser(db, DANA, "dana.reyes@haleortiz.example");
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'staff')", [firm, DANA]);
    await call(RACHEL, "public.share_matter($1, $2)", [teamMatter, DANA]);
    expect(await reads(DANA, teamMatter)).toBe(true);
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, DANA]);
    expect(await reads(DANA, teamMatter)).toBe(false);
    // The share stays on the record, and doesn't come back with a new membership.
    expect((await db.query("select id from public.access_grants where grantee_id = $1 and revoked_at is null", [DANA])).rows).toHaveLength(1);
    await db.query("insert into public.workspace_members (workspace_id, user_id, role, created_at) values ($1, $2, 'staff', now() + interval '1 second')", [
      firm,
      DANA,
    ]);
    expect(await reads(DANA, teamMatter)).toBe(false);
  });
});

describe("who sees shares, reviews and the trail", () => {
  it("shows a share to its member, its granter, the matter's deciders and admins; reviews to owners and admins", async () => {
    const g = await call<string>(RACHEL, "public.share_matter($1, $2, $3::timestamptz)", [teamMatter, PRIYA, inAnHour()]);
    const sees = (user: string) => asUser(user, (tx) => tx.query("select id from public.access_grants where id = $1", [g])).then((r) => r.rows.length);
    expect(await sees(PRIYA)).toBe(1);
    expect(await sees(RACHEL)).toBe(1);
    expect(await sees(ALEX)).toBe(1);
    expect(await sees(SAM)).toBe(0);
    expect(await sees(OMAR)).toBe(0);

    expect((await refused(call(PRIYA, "public.record_access_review($1)", [firm]))).hint).toBe("access_not_allowed");
    expect((await refused(call(OMAR, "public.record_access_review($1)", [firm]))).hint).toBe("access_not_allowed");
    const review = await call<string>(ALEX, "public.record_access_review($1, $2)", [firm, "December review"]);
    const row = await one<{ grant_count: number; reviewed_by: string }>("select grant_count, reviewed_by from public.access_reviews where id = $1", [review]);
    expect(row.reviewed_by).toBe(ALEX);
    expect(row.grant_count).toBeGreaterThan(0);
    expect((await asUser(PRIYA, (tx) => tx.query("select id from public.access_reviews"))).rows).toHaveLength(0);
    expect((await asUser(RACHEL, (tx) => tx.query("select id from public.access_reviews"))).rows).toHaveLength(1);

    const actions = (await db.query<{ action: string }>("select distinct action from public.audit_events where action like 'access.%' order by action")).rows.map(
      (r) => r.action,
    );
    expect(actions).toEqual([
      "access.approved",
      "access.client_shared",
      "access.declined",
      "access.requested",
      "access.reviewed",
      "access.revoked",
      "access.shared",
    ]);
    // An admin sharing with themselves is on the trail as such.
    await call(ALEX, "public.share_matter($1, $2)", [betaMatter, ALEX]);
    const self = await one<{ detail: { self: boolean } }>("select detail from public.audit_events where action = 'access.shared' order by at desc limit 1");
    expect(self.detail.self).toBe(true);
  });
});
