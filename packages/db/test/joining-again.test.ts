import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listCovers, PostgresConnectorLinks, removeTeamMember, SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Somebody who joins a firm again starts with no team places: not on a matter's team, not covering, nobody's share with
 * them, no invitation to a private event, no link for their assistant. What they did before keeps their name.
 */
const { dana, sam } = SEED.people; // The owner and an attorney.
const firm = SEED.firmId;
const LEE = "5eed0000-0000-4000-8000-0000000001ee"; // attorney, who leaves and joins again
const OTHER = "5eed0000-0000-4000-8000-0000000007e1"; // owns another firm
const THIRD = "5eed0000-0000-4000-8000-0000000007e2"; // and somebody who owns a third

let pg: TestPg;
let db: SpectorDb;
let n = 0;

const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows[0]?.v as T);
const refusal = (p: Promise<unknown>) => p.then(() => "ok", (e: Error) => e.message);
const count = (table: string, where: string, params: unknown[]) => one<number>(`select count(*)::int as v from public.${table} where ${where}`, params);

const join = (who: string = LEE, ws: string = firm) =>
  pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney') on conflict (workspace_id, user_id) do nothing", [ws, who]);
const leave = () => removeTeamMember(db, { userId: dana, firmId: firm }, LEE);
const leaveAndJoin = async () => {
  await leave();
  await join();
};

const matter = (access: "open" | "team" | "walled", by: string = dana) =>
  one<string>(
    `insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by)
     values ($1, (select id from public.clients where workspace_id = $1 and name = $2), $3, $4, $5, $5) returning id as v`,
    [firm, "Harbor Mills", `Matter ${++n}`, access, by],
  );
const onTeam = (m: string, role = "member") =>
  pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, $4, $5)", [m, firm, LEE, role, dana]);
const places = () => count("matter_team", "workspace_id = $1 and user_id = $2", [firm, LEE]);
const opens = async (m: string, who: string = LEE) => (await as<number>(who, "select count(*)::int as v from public.matters where id = $1", [m])) === 1;

beforeAll(async () => {
  pg = await createTestDb();
  db = testSpectorDb(pg);
  await seedTestFirm(pg);
  await createUser(pg, LEE, "lee.park@haleortiz.example");
  await createUser(pg, OTHER, "owner@elsewhere.example");
  await createUser(pg, THIRD, "owner@third.example");
  await pg.query("update public.profiles set display_name = 'Lee Park' where id = $1", [LEE]);
  await pg.query("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Harbor Mills', 'client', $2)", [firm, dana]);
}, 120_000);
beforeEach(() => join());

describe("matter teams", () => {
  it("they start on none, and open only what the whole firm opens", async () => {
    const [open, team, walled] = [await matter("open"), await matter("team"), await matter("walled")];
    for (const m of [open, team, walled]) await onTeam(m);
    expect([await opens(open), await opens(team), await opens(walled)]).toEqual([true, true, true]);
    await leave();
    expect([await opens(open), await opens(team), await opens(walled)]).toEqual([false, false, false]);
    await join();
    expect([await opens(open), await opens(team), await opens(walled)]).toEqual([true, false, false]);
    expect(await places()).toBe(0);
  });

  it("there's no moment when they're in the firm with a place from before", async () => {
    const walled = await matter("walled");
    await onTeam(walled);
    await leave();
    const together = await one<number>(
      `with back as (insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney') returning user_id)
       select count(*)::int as v from back`,
      [firm, LEE],
    );
    expect(together).toBe(1);
    expect(await places()).toBe(0);
  });

  it("holds for somebody who takes up an invitation as they sign in", async () => {
    const walled = await matter("walled");
    await onTeam(walled);
    await leave();
    await pg.query("insert into public.member_invites (workspace_id, user_id, role, invited_by, auto_join) values ($1, $2, 'attorney', $3, true)", [firm, LEE, dana]);
    await pg.query("update auth.users set last_sign_in_at = clock_timestamp() where id = $1", [LEE]);
    expect(await count("workspace_members", "workspace_id = $1 and user_id = $2", [firm, LEE])).toBe(1);
    expect(await opens(walled)).toBe(false);
  });

  it("adding somebody who's in the firm already takes nothing from them", async () => {
    const walled = await matter("walled");
    await onTeam(walled);
    await join();
    expect(await opens(walled)).toBe(true);
  });

  it("a matter they alone led keeps their name, and lets them in again only when somebody adds them", async () => {
    const [team, walled] = [await matter("team", LEE), await matter("walled", LEE)];
    await leaveAndJoin();
    expect(await places()).toBe(0);
    for (const m of [team, walled]) {
      expect(await one("select lead_id as v from public.matters where id = $1", [m])).toBe(LEE);
      expect(await opens(m)).toBe(false);
      expect(await as(LEE, "select private.supervises_matter($1) as v", [m])).toBe(false);
    }
    // The matter's page offers to add them; choosing them again does.
    expect(await as(dana, "select public.matter_lead_shut_out($1) as v", [team])).toBe("add");
    await as(dana, "select public.bulk_update('matter', $1::uuid[], 'lead_id', to_jsonb($2::text)) as v", [[team], LEE]);
    expect(await opens(team)).toBe(true);
  });

  it("a matter still keeps its last lead otherwise", async () => {
    const m = await matter("team");
    expect(await refusal(pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [m, dana]))).toBe("A matter needs at least one lead.");
    await leaveAndJoin();
    expect(await refusal(pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [m, dana]))).toBe("A matter needs at least one lead.");
  });

  it("the matter's activity says why, and names nobody as having done it", async () => {
    const m = await matter("team");
    await onTeam(m);
    await leaveAndJoin();
    const last = (
      await pg.query("select actor_label, action, subject_user_id, detail from public.audit_events where matter_id = $1 order by id desc limit 1", [m])
    ).rows[0];
    expect(last).toEqual({ actor_label: "Spector", action: "matter_team_removed", subject_user_id: LEE, detail: { role: "member", joined_again: true } });
  });

  it("their places in another firm are left alone", async () => {
    const theirs = await one<string>("insert into public.workspaces (kind, name, created_by) values ('org', 'Elsewhere PLLC', $1) returning id as v", [OTHER]);
    // Nobody joins a second firm any more (20261229000112); whoever was in two before still is.
    await pg.exec("set session_replication_role = replica");
    for (const table of ["member_anchors", "workspace_members"]) await pg.query(`insert into public.${table} (workspace_id, user_id) values ($1, $2)`, [theirs, LEE]);
    await pg.exec("set session_replication_role = origin");
    const c = await one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Quarry', 'client', $2) returning id as v", [theirs, OTHER]);
    const m = await one<string>("insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, 'Quarry lease', 'walled', $3) returning id as v", [theirs, c, OTHER]);
    await pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, added_by) values ($1, $2, $3, $4)", [m, theirs, LEE, OTHER]);
    await pg.query("insert into public.access_grants (workspace_id, grantee_id, client_id, granted_by) values ($1, $2, $3, $4)", [theirs, LEE, c, OTHER]);
    await leave();
    expect(await opens(m)).toBe(true);
    expect(await count("access_grants", "workspace_id = $1 and revoked_at is null", [theirs])).toBe(1);
    expect(await join().then(() => "ok", (e: Error) => e.message)).toMatch(/They are in another firm/);
    await pg.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [theirs, LEE]);
  });
});

describe("what was given to them", () => {
  it("a cover they were given has ended, stays on record, and its tasks go back", async () => {
    const m = await matter("team");
    const cover = await as<string>(dana, "select public.grant_cover($1, $2, $3::uuid[], now() + interval '5 days', '{tasks}'::text[], null, 'return') as v", [dana, LEE, [m]]);
    expect(await opens(m)).toBe(true);
    await leaveAndJoin();
    expect(await opens(m)).toBe(false);
    expect((await listCovers(db, { userId: dana, firmId: firm })).find((c) => c.id === cover)).toMatchObject({ state: "ended", substituteId: LEE });
    expect(await one("select settled_at is not null as v from public.covers where id = $1", [cover])).toBe(true);
  });

  it("a cover somebody else was given of their matters goes on", async () => {
    const m = await matter("team", LEE);
    await as(dana, "select public.grant_cover($1, $2, $3::uuid[], now() + interval '5 days', '{tasks}'::text[], null, 'return') as v", [LEE, sam, [m]]);
    await leaveAndJoin();
    expect(await opens(m, sam)).toBe(true);
  });

  it("a matter or client shared with them stays closed, and the share has ended", async () => {
    const m = await matter("team");
    const client = await one<string>("select client_id as v from public.matters where id = $1", [m]);
    const gave = (at: "matter_id" | "client_id", id: string, until: string | null = null, since = "now()") =>
      one<string>(`insert into public.access_grants (workspace_id, grantee_id, ${at}, granted_by, ends_at, created_at) values ($1, $2, $3, $4, $5, ${since}) returning id as v`, [firm, LEE, id, dana, until]);
    const over = await gave("matter_id", await matter("team"), "2026-01-02", "timestamptz '2026-01-01'");
    const shares = [await gave("matter_id", m), await gave("client_id", client)];
    expect(await opens(m)).toBe(true);
    await leaveAndJoin();
    expect(await opens(m)).toBe(false);
    expect(await count("access_grants", "workspace_id = $1 and grantee_id = $2 and revoked_at is null", [firm, LEE])).toBe(0);
    const said = (await pg.query("select target_id, actor_label, summary, detail from public.audit_events where action = 'access.revoked' and target_id = any($1::text[])", [[...shares, over]])).rows;
    // One whose last day had passed ended by itself.
    expect(said.map((x) => (x as { target_id: string }).target_id).sort()).toEqual([...shares].sort());
    expect(said[0]).toMatchObject({ actor_label: "Spector", detail: { joined_again: true }, summary: expect.stringMatching(/share: they joined the firm again$/) });

    // Shared with them again, it opens.
    await gave("matter_id", m);
    expect(await opens(m)).toBe(true);
  });

  it("what they had asked to open is taken back, so asking again tells whoever decides", async () => {
    const m = await matter("team");
    const ask = () => as(LEE, "select public.request_matter_access($1) as v", [m]);
    const asked = async () => (await pg.query("select status from public.access_requests where matter_id = $1 and requester_id = $2 order by created_at", [m, LEE])).rows.map((r) => (r as { status: string }).status);
    const told = () => count("notifications", "record_id = $1 and kind = 'access_request' and user_id = $2 and read_at is null", [m, dana]);
    await ask();
    expect([await asked(), await told()]).toEqual([["pending"], 1]);
    await leaveAndJoin();
    expect([await asked(), await told()]).toEqual([["withdrawn"], 0]);
    expect(await count("notifications", "user_id = $1 and kind = 'access_answer'", [LEE])).toBe(0);
    await ask();
    expect([await asked(), await told()]).toEqual([["withdrawn", "pending"], 1]);
  });

  it("a document shared with them is theirs only as it is the firm's", async () => {
    const m = await matter("open");
    const doc = await one<string>(
      "insert into public.documents (workspace_id, matter_id, client_id, title, owner_id, created_by, general_role) select $1, $2, x.client_id, 'Lease', $3, $3, 'viewer' from public.matters x where x.id = $2 returning id as v",
      [firm, m, dana],
    );
    await as(dana, "select public.document_share($1, $2, 'editor') as v", [doc, LEE]);
    const role = () => one("select private.document_role_of($1, $2) as v", [LEE, doc]);
    expect(await role()).toBe("editor");
    await leaveAndJoin();
    expect(await role()).toBe("viewer");
  });

  it("a chat shared with them is closed, and their own chats are still theirs", async () => {
    const chat = (by: string) => one<string>("insert into public.conversations (workspace_id, title, created_by) values ($1, 'Questions', $2) returning id as v", [firm, by]);
    const [danas, own] = [await chat(dana), await chat(LEE)];
    await as(dana, "insert into public.conversation_shares (workspace_id, conversation_id, member_id) values ($1, $2, $3) returning true as v", [firm, danas, LEE]);
    const reads = (c: string) => as(LEE, "select private.can_view_conversation($1) as v", [c]);
    expect([await reads(danas), await reads(own)]).toEqual([true, true]);
    await leaveAndJoin();
    expect([await reads(danas), await reads(own)]).toEqual([false, true]);
  });

  it("a private channel doesn't have them in it", async () => {
    const ch = await as<string>(dana, "select public.channel_create($1, $2, null, true, $3::uuid[]) as v", [firm, `partners-${++n}`, [LEE]]);
    const reads = () => as(LEE, "select private.can_read_channel($1) as v", [ch]);
    expect(await reads()).toBe(true);
    await leaveAndJoin();
    expect(await reads()).toBe(false);
  });

  it("a review table on a walled matter is closed with it", async () => {
    const m = await matter("walled");
    await onTeam(m);
    const t = await as<string>(dana, "insert into public.review_tables (matter_id, workspace_id, name) values ($1, $2, 'Diligence') returning id as v", [m, firm]);
    const reads = () => as(LEE, "select count(*)::int as v from public.review_tables where id = $1", [t]);
    expect(await reads()).toBe(1);
    await leaveAndJoin();
    expect(await reads()).toBe(0);
  });

  it("a link they made for their assistant is off for good, and one in another firm isn't", async () => {
    const links = new PostgresConnectorLinks(pg);
    const elsewhere = await one<string>("insert into public.workspaces (kind, name, created_by) values ('org', 'Third Firm', $1) returning id as v", [THIRD]);
    const link = (firmId: string) => links.issue({ tokenHash: randomUUID().replaceAll("-", "").repeat(2), kind: "member", ownerId: LEE, firmId, expiresAt: null });
    const [here, there] = [await link(firm), await link(elsewhere)];
    await leaveAndJoin();
    expect(await links.listOwned(LEE, firm)).toEqual([]);
    expect((await links.listOwned(LEE, elsewhere)).map((l) => l.id)).toEqual([there.id]);
    expect(await one("select revoked_at is not null as v from public.connector_links where id = $1", [here.id])).toBe(true);
  });
});

describe("the calendar", () => {
  const event = (by: string, visibility: "default" | "private", when: string, recurrence: string | null = null) =>
    one<string>(
      `insert into public.events (workspace_id, title, organizer_id, visibility, starts_at, ends_at, time_zone, recurrence, created_by)
       values ($1, 'A word', $2, $3, now() + $4::interval, now() + $4::interval + interval '1 hour', 'America/New_York', $5, $2) returning id as v`,
      [firm, by, visibility, when, recurrence],
    );
  const invite = (e: string) => as(dana, "insert into public.event_guests (event_id, workspace_id, user_id) values ($1, $2, $3) returning true as v", [e, firm, LEE]);
  const reads = (e: string) => as<number>(LEE, "select count(*)::int as v from public.events where id = $1", [e]);
  const listed = (e: string) => count("event_guests", "event_id = $1 and user_id = $2", [e, LEE]);

  it("a private event to come has them off its list, and can invite them again", async () => {
    const e = await event(dana, "private", "3 days");
    await invite(e);
    expect(await reads(e)).toBe(1);
    await leaveAndJoin();
    expect([await reads(e), await listed(e)]).toEqual([0, 0]);
    await invite(e);
    expect(await reads(e)).toBe(1);
  });

  it("a private event that's over keeps their name and is closed to them", async () => {
    const e = await event(dana, "private", "-3 days");
    await invite(e);
    await leaveAndJoin();
    expect([await reads(e), await listed(e)]).toEqual([0, 1]);
  });

  it("an event the whole firm sees keeps them as a guest, and their own private events are still theirs", async () => {
    const [shared, own] = [await event(dana, "default", "3 days"), await event(LEE, "private", "3 days")];
    await invite(shared);
    await leaveAndJoin();
    expect([await reads(shared), await listed(shared), await reads(own)]).toEqual([1, 1, 1]);
  });

  it("the notes of a meeting on a private event are closed with it", async () => {
    const e = await event(dana, "private", "-3 days");
    await invite(e);
    const s = await as<string>(
      dana,
      `insert into public.meeting_sessions (workspace_id, title, starts_at, ends_at, time_zone, event_id)
       select workspace_id, title, starts_at, ends_at, time_zone, id from public.events where id = $1 returning id as v`,
      [e],
    );
    const readsMeeting = () => as(LEE, "select private.can_read_meeting($1) as v", [s]);
    expect(await readsMeeting()).toBe(true);
    await leaveAndJoin();
    expect(await readsMeeting()).toBe(false);
  });
});

describe("what they did before", () => {
  it("keeps their name: matters and tasks they made or were given, and the firm's record of it", async () => {
    const m = await matter("open", LEE);
    const task = await one<string>("insert into public.tasks (workspace_id, title, assignee_id, matter_id, created_by) values ($1, 'File it', $2, $3, $2) returning id as v", [firm, LEE, m]);
    const by = () => count("audit_events", "workspace_id = $1 and actor_id = $2", [firm, LEE]);
    const before = await by();
    await leaveAndJoin();
    expect(await one("select array[created_by, lead_id] as v from public.matters where id = $1", [m])).toEqual([LEE, LEE]);
    expect(await one("select array[created_by, assignee_id] as v from public.tasks where id = $1", [task])).toEqual([LEE, LEE]);
    expect(await by()).toBeGreaterThanOrEqual(before);
  });
});
