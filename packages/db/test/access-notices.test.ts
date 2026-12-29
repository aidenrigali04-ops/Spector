import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createTestDbBefore, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Asking for access tells somebody (firm setup, slice 4b; 20261228000910): the matter's leads who can open it, or with
 * none to hear it the owners and admins who can, and nobody outside a wall. Whoever asked hears the answer, and a declined one
 * names neither the matter nor who said no. Hale & Ortiz LLP is synthetic.
 */
const RACHEL = "00000000-0000-4000-8000-0000000009a1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000009a2"; // paralegal, who asks
const SAM = "00000000-0000-4000-8000-0000000009a3"; // attorney, who leads
const ALEX = "00000000-0000-4000-8000-0000000009a4"; // admin
const LENA = "00000000-0000-4000-8000-0000000009a5"; // attorney, the second lead
const NOOR = "00000000-0000-4000-8000-0000000009a6"; // who made and led every matter, and has left the firm
const NAMES = new Map([[RACHEL, "Rachel"], [PRIYA, "Priya"], [SAM, "Sam"], [ALEX, "Alex"], [LENA, "Lena"], [NOOR, "Noor"]]);

let db: TestPg;
let firm: string;
let acme: string;
let n = 0;

const one = async <T>(sql: string, params: unknown[] = [], on: Queryable = db) => (await on.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = <T>(who: string, sql: string, params: unknown[] = []) => testSpectorDb(db).asMember(who, (tx) => one<T>(sql, params, tx));

async function firmIn(pg: TestPg) {
  for (const [user, name] of NAMES) await createUser(pg, user, `${name.toLowerCase()}@haleortiz.example`);
  const ws = await one<string>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id as v", [RACHEL], pg);
  await pg.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney'), ($1, $4, 'admin'), ($1, $5, 'attorney')",
    [ws, PRIYA, SAM, ALEX, LENA],
  );
  const c = await one<string>("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id as v", [ws, RACHEL], pg);
  return { ws, c };
}
/** A matter with a lead attorney (or none) and a team. With no lead on it, it's still led by somebody who has left. */
async function matter(access: string, lead: string | null, team: [string, "lead" | "member"][] = [], on: { pg: TestPg; ws: string; c: string } = { pg: db, ws: firm, c: acme }) {
  await on.pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [on.ws, NOOR]);
  const id = await one<string>("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, $3, $4, $5, $6) returning id as v", [on.ws, on.c, `Matter ${++n}`, access, lead, NOOR], on.pg);
  for (const [who, role] of team) await on.pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, $4, $5) on conflict (matter_id, user_id) do update set role = excluded.role", [id, on.ws, who, role, RACHEL]);
  if (lead && !team.some(([who]) => who === lead)) await on.pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [id, lead]);
  if (team.some(([, role]) => role === "lead")) await on.pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [id, NOOR]);
  await on.pg.query("delete from public.workspace_members where user_id = $1", [NOOR]);
  return id;
}
const ask = (m: string, who = PRIYA, note: string | null = null) => as(who, "select public.request_matter_access($1, $2) as v", [m, note]);
const requestOn = (m: string, who = PRIYA) => one<string>("select id as v from public.access_requests where matter_id = $1 and requester_id = $2 order by created_at desc limit 1", [m, who]);
const decide = (m: string, by: string, approve: boolean) => requestOn(m).then((r) => as<string>(by, "select public.decide_access_request($1, $2) as v", [r, approve]));
/** Whoever has a notice of a matter's requests, and whether it's unread. */
async function told(m: string, kind = "access_request") {
  const rows = await db.query<{ user_id: string; unread: boolean }>(
    "select n.user_id, n.read_at is null as unread from public.notifications n join public.access_requests r on r.id = n.access_request_id where r.matter_id = $1 and n.kind = $2",
    [m, kind],
  );
  return Object.fromEntries(rows.rows.map((r) => [NAMES.get(r.user_id), r.unread ? "unread" : "read"]).sort());
}
/** What a member reads of a matter's requests in their own notices. */
const reads = (who: string, m: string) =>
  as<object[]>(
    who,
    `select coalesce(jsonb_agg(jsonb_build_object('kind', n.kind, 'record', n.record_id, 'by', n.actor_id, 'detail', n.detail)), '[]') as v
     from public.notifications n where n.access_request_id in (select r.id from public.access_requests r where r.matter_id = $1)`,
    [m],
  );
const assignments = (who: string, on: boolean) =>
  db.query(
    "insert into public.notification_preferences (workspace_id, user_id, assignments) values ($1, $2, $3) on conflict (workspace_id, user_id) do update set assignments = excluded.assignments",
    [firm, who, on],
  );

beforeAll(async () => {
  db = await createTestDb();
  ({ ws: firm, c: acme } = await firmIn(db));
}, 120_000);

describe("asking for a matter", () => {
  it("tells its lead attorney and its team's leads, and nobody else", async () => {
    const m = await matter("team", SAM, [[SAM, "member"], [LENA, "lead"], [ALEX, "member"]]);
    await ask(m, PRIYA, "Covering the filing");
    expect(await told(m)).toEqual({ Lena: "unread", Sam: "unread" });
    expect(await reads(SAM, m)).toEqual([{ kind: "access_request", record: m, by: PRIYA, detail: null }]);
    // Asked again while it waits, it's the same request.
    await ask(m);
    expect(await told(m)).toEqual({ Lena: "unread", Sam: "unread" });
    expect(await one("select count(*)::int as v from public.notifications where record_id = $1 and kind = 'access_request'", [m])).toBe(2);
  });

  it("tells the owners and admins who can open it when whoever led it has left", async () => {
    const none = await matter("team", null, [[LENA, "member"]]);
    await ask(none);
    expect(await told(none)).toEqual({ Alex: "unread", Rachel: "unread" });
    // Its lead attorney isn't inside the wall, so they don't answer for it: of the owners and admins, only Alex is.
    const behind = await matter("walled", SAM, [[ALEX, "member"], [LENA, "member"]]);
    await ask(behind);
    expect(await told(behind)).toEqual({ Alex: "unread" });
    // And nobody at all, when nobody who could answer is inside.
    const closed = await matter("walled", null, [[LENA, "member"]]);
    await ask(closed);
    expect(await told(closed)).toEqual({});
  });

  it("tells nobody of a matter they could open, or that isn't there", async () => {
    const all = () => one<number>("select count(*)::int as v from public.notifications where kind = 'access_request'");
    const [before, open] = [await all(), await matter("open", SAM)];
    await ask(open);
    await ask("00000000-0000-4000-8000-00000000dead");
    expect(await all()).toBe(before);
  });

  it("isn't heard by someone who turned assignments off, and by the owners and admins when no lead would hear it", async () => {
    const [two, only, behind] = [await matter("team", SAM, [[LENA, "lead"], [SAM, "member"]]), await matter("team", SAM, [[SAM, "member"]]), await matter("walled", SAM, [[SAM, "lead"], [ALEX, "member"]])];
    await assignments(SAM, false);
    await assignments(RACHEL, false);
    for (const m of [two, only, behind]) await ask(m);
    await assignments(SAM, true);
    await assignments(RACHEL, true);
    expect(await told(two)).toEqual({ Lena: "unread" });
    expect(await told(only)).toEqual({ Alex: "unread" });
    expect(await told(behind)).toEqual({ Alex: "unread" });
  });

  it("stays readable only while the matter is", async () => {
    const m = await matter("team", SAM, [[SAM, "member"], [LENA, "lead"]]);
    await ask(m);
    await db.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [m, SAM]);
    expect(await reads(SAM, m)).toEqual([]);
    expect(await reads(LENA, m)).toHaveLength(1);
  });
});

describe("when the last person told leaves the firm", () => {
  const leave = (who: string) => db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, who]);
  const back = (who: string, role: string) => db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, $3)", [firm, who, role]);

  it("tells whoever answers for the matter now, and nobody of a request somebody still has", async () => {
    const [alone, two] = [await matter("team", SAM, [[SAM, "member"]]), await matter("team", SAM, [[SAM, "member"], [LENA, "lead"]])];
    const [behind, answered] = [await matter("walled", SAM, [[SAM, "lead"], [LENA, "member"]]), await matter("team", SAM, [[SAM, "member"]])];
    for (const m of [alone, two, behind, answered]) await ask(m);
    await decide(answered, SAM, false);
    await leave(SAM);
    expect(await told(alone)).toEqual({ Alex: "unread", Rachel: "unread" });
    expect(await reads(RACHEL, alone)).toEqual([{ kind: "access_request", record: alone, by: PRIYA, detail: null }]);
    expect(await told(two)).toEqual({ Lena: "unread" });
    // Nobody left inside this wall answers for it, and nobody hears of one that was answered.
    expect(await told(behind)).toEqual({});
    expect(await told(answered)).toEqual({});
    await back(SAM, "attorney");
  });

  it("tells nobody of one whose asker has left", async () => {
    const m = await matter("team", SAM, [[SAM, "member"]]);
    await ask(m);
    await leave(PRIYA);
    await leave(SAM);
    expect(await told(m)).toEqual({});
    await back(SAM, "attorney");
    await back(PRIYA, "paralegal");
  });
});

describe("the answer", () => {
  it("approved: names the matter and who approved it, and is read for everyone who could have answered", async () => {
    const m = await matter("team", SAM, [[SAM, "member"], [LENA, "lead"]]);
    await ask(m);
    expect(await decide(m, LENA, true)).toBe("shared");
    expect(await told(m)).toEqual({ Lena: "read", Sam: "read" });
    expect(await reads(PRIYA, m)).toEqual([{ kind: "access_answer", record: m, by: LENA, detail: null }]);
    // Once the share ends, so does what it says.
    await as(LENA, "select public.revoke_access_grant(id) as v from public.access_grants where matter_id = $1", [m]);
    expect(await reads(PRIYA, m)).toEqual([]);
  });

  it("declined: names neither the matter nor who declined it", async () => {
    const m = await matter("walled", SAM, [[SAM, "lead"]]);
    await ask(m, PRIYA, "Diligence binder index");
    expect(await decide(m, SAM, false)).toBe("declined");
    expect(await told(m)).toEqual({ Sam: "read" });
    expect(await reads(PRIYA, m)).toEqual([{ kind: "access_answer", record: null, by: null, detail: null }]);
    const mine = await as<object[]>(PRIYA, "select jsonb_agg(to_jsonb(n)) as v from public.notifications n where n.access_request_id = $1", [await requestOn(m)]);
    expect(JSON.stringify(mine)).not.toContain(m);
    expect(JSON.stringify(mine)).not.toContain(SAM);
  });

  it("on a walled matter, says once that they were added to its team", async () => {
    const m = await matter("walled", SAM, [[SAM, "lead"]]);
    await ask(m);
    expect(await decide(m, SAM, true)).toBe("team");
    expect(await told(m, "access_answer")).toEqual({});
    expect(await as(PRIYA, "select jsonb_agg(n.kind) as v from public.notifications n where n.record_id = $1", [m])).toEqual(["team"]);
  });

  it("says nothing more to someone who was put on the team while they waited, whichever way it's answered", async () => {
    for (const approve of [true, false]) {
      const m = await matter("team", SAM, [[SAM, "member"]]);
      await ask(m);
      await as(RACHEL, "with t as (insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4) returning 1) select count(*)::int as v from t", [m, firm, PRIYA, RACHEL]);
      expect(await decide(m, SAM, approve)).toBe(approve ? "already" : "declined");
      expect(await told(m)).toEqual({ Sam: "read" });
      expect(await told(m, "access_answer")).toEqual({});
      expect(await as(PRIYA, "select jsonb_agg(n.kind) as v from public.notifications n where n.record_id = $1", [m])).toEqual(["team"]);
    }
  });

  it("declined once they can open it: says so, by whoever shared it", async () => {
    // Rachel shares the matter, and Sam declines the request that was still listed.
    const [shared, whole] = [await matter("team", SAM, [[SAM, "member"]]), await matter("team", SAM, [[SAM, "member"]])];
    for (const m of [shared, whole]) await ask(m);
    await as(RACHEL, "select public.share_matter($1, $2) as v", [shared, PRIYA]);
    // And this one went to the whole firm.
    await db.query("update public.matters set access = 'open' where id = $1", [whole]);
    for (const m of [shared, whole]) expect(await decide(m, SAM, false)).toBe("declined");
    expect(await reads(PRIYA, shared)).toEqual([{ kind: "access_answer", record: shared, by: RACHEL, detail: null }]);
    expect(await reads(PRIYA, whole)).toEqual([{ kind: "access_answer", record: whole, by: null, detail: null }]);
  });

  it("isn't told to someone who gave it themselves", async () => {
    // Alex, an admin, asks for a walled matter, which is its team's by the time Alex looks.
    const m = await matter("walled", SAM, [[SAM, "lead"]]);
    await ask(m, ALEX);
    await db.query("update public.matters set access = 'team' where id = $1", [m]);
    await as(ALEX, "select public.decide_access_request($1, true) as v", [await requestOn(m, ALEX)]);
    expect(await told(m)).toEqual({ Sam: "read" });
    expect(await told(m, "access_answer")).toEqual({});
  });

  it("taken back: nobody has it waiting, and nobody is answered", async () => {
    const m = await matter("team", SAM, [[SAM, "member"]]);
    await ask(m);
    await as(PRIYA, "select public.withdraw_access_request($1) as v", [await requestOn(m)]);
    expect(await told(m)).toEqual({ Sam: "read" });
    expect(await told(m, "access_answer")).toEqual({});
  });

  it("still goes through for someone who turned assignments off, or has left the firm", async () => {
    const [quiet, gone] = [await matter("team", SAM, [[SAM, "member"]]), await matter("team", SAM, [[SAM, "member"]])];
    await assignments(PRIYA, false);
    await ask(quiet);
    expect(await decide(quiet, SAM, true)).toBe("shared");
    await assignments(PRIYA, true);
    expect(await told(quiet, "access_answer")).toEqual({});
    await ask(gone);
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, PRIYA]);
    expect(await decide(gone, SAM, false)).toBe("declined");
    expect(await told(gone, "access_answer")).toEqual({});
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal')", [firm, PRIYA]);
  });
});

describe("the rules", () => {
  it("let nobody ask who answers for a matter, or write a notice", async () => {
    const m = await matter("team", SAM, [[SAM, "member"]]);
    await expect(as(PRIYA, "select private.access_answerers($1) as v", [m])).rejects.toThrow(/only the database asks/);
    await expect(as(PRIYA, "select private.answers_for($1, $2) as v", [SAM, m])).rejects.toThrow(/only the database asks/);
    await expect(as(PRIYA, "insert into public.notifications (workspace_id, user_id, kind, access_request_id) values ($1, $2, 'access_answer', $3) returning id as v", [firm, PRIYA, m])).rejects.toThrow(/permission denied/);
  });

  it("say the same of who answers for a matter as each is told themselves", async () => {
    const matters = [
      await matter("team", SAM, [[SAM, "member"], [LENA, "lead"]]), await matter("team", null, [[LENA, "member"]]), await matter("open", SAM),
      await matter("walled", SAM, [[ALEX, "member"], [LENA, "member"]]), await matter("walled", LENA, [[LENA, "member"], [SAM, "lead"]]),
    ];
    for (const m of matters)
      for (const who of [RACHEL, PRIYA, SAM, ALEX, LENA]) {
        const [asked, own] = [await one<boolean>("select private.answers_for($1, $2) as v", [who, m]), await as<boolean>(who, "select private.can_decide_access($1) as v", [m])];
        expect([NAMES.get(who), m, asked]).toEqual([NAMES.get(who), m, own]);
      }
  });

  it("keep who answered, and what they wrote down, off the request members read", async () => {
    const m = await matter("walled", SAM, [[SAM, "lead"]]);
    await ask(m, PRIYA, "Diligence binder index");
    const r = await requestOn(m);
    await as(SAM, "select public.decide_access_request($1, false, null, 'Not on this one') as v", [r]);
    const read = (who: string, columns: string) => as<Record<string, unknown>>(who, `select to_jsonb(x) as v from (select ${columns} from public.access_requests where id = $1) x`, [r]);
    expect(await read(PRIYA, "status, note, decided_at is not null as answered")).toEqual({ status: "declined", note: "Diligence binder index", answered: true });
    for (const column of ["decided_by", "decision_note", "*"]) await expect(read(PRIYA, column)).rejects.toThrow(/permission denied/);
    expect(await one("select detail as v from public.audit_events where action = 'access.declined' and target_id = $1", [r])).toBeTruthy();
  });

  it("tell whoever answers for a request that was already waiting", async () => {
    const old = await createTestDbBefore("20261228000910_access_notices.sql");
    const { ws, c } = await firmIn(old.db);
    const [waiting, answered] = [await matter("team", SAM, [[SAM, "member"]], { pg: old.db, ws, c }), await matter("team", SAM, [[SAM, "member"]], { pg: old.db, ws, c })];
    for (const m of [waiting, answered]) await old.db.query("insert into public.access_requests (workspace_id, requester_id, matter_id, source, created_at) values ($1, $2, $3, 'link', '2026-12-20T15:00:00Z')", [ws, PRIYA, m]);
    await old.db.query("update public.access_requests set status = 'declined', decided_at = now(), decided_by = $2 where matter_id = $1", [answered, SAM]);
    await old.applyRest();
    const rows = await old.db.query("select user_id, record_id, actor_id, created_at = '2026-12-20T15:00:00Z' as then, read_at from public.notifications where kind = 'access_request'");
    expect(rows.rows).toEqual([{ user_id: SAM, record_id: waiting, actor_id: PRIYA, then: true, read_at: null }]);
    await old.db.close();
  }, 120_000);
});
