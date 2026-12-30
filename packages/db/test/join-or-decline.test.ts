import { createHash, randomBytes, randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { changeTeamRole, inviteTeamMember, listTeam, noteInviteResent, removeTeamMember, SEED, type SpectorDb } from "../src";
import { asAnon, createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Whoever is invited to a firm joins or declines (20261229000112). A workspace they have to themselves is set aside as
 * they join, with nothing in it changed, and comes back when they're in no firm any more. Every name is invented.
 */
const { dana, sam } = SEED.people; // The firm's owner and an attorney there.
const firm = SEED.firmId;

let pg: TestPg;
let db: SpectorDb;
let person: string; // Invited in every test, with a workspace of their own.
let own: string;
let n = 0;

type Row = Record<string, unknown>;
const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows[0]?.v as T);
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<{ v: T }>(sql, params)).rows[0]?.v as T);
const refusal = (p: Promise<unknown>) => p.then(() => "ok", (e: Error) => e.message);

const account = async (name: string) => {
  const id = randomUUID();
  await createUser(pg, id, `${name.toLowerCase().replace(/\W+/g, ".")}.${++n}@elsewhere.example`);
  await pg.query("update public.profiles set display_name = $2 where id = $1", [id, name]);
  await pg.query("update auth.users set last_sign_in_at = now() - interval '1 day' where id = $1", [id]);
  return id;
};
const workspace = (owner: string, name: string) =>
  one<string>("insert into public.workspaces (kind, name, created_by) values ('org', $2, $1) returning id as v", [owner, name]);
const invite = (who: string, role: "attorney" | "owner" | "staff" = "attorney", by = dana, to = firm) =>
  inviteTeamMember(db, { userId: by, firmId: to }, { userId: who, role });
const answer = (who: string, joining: boolean, ws = firm) => as<string>(who, "select public.answer_invitation($1, $2) as v", [ws, joining]);
const remove = (who: string) => removeTeamMember(db, { userId: dana, firmId: firm }, who);
interface Mine {
  invitations: { firm_id: string; firm: string; role: string; by: string; ended: boolean; ask: string | null }[];
  now: null | { in: "own"; firm: string; open: Record<string, number>; unanswered: number } | { in: "firm"; firm: string; only_owner: boolean; ask: string[] };
}
const mine = (who: string) => as<Mine>(who, "select public.my_invitations() as v");
const firms = async (who: string) =>
  (await pg.query<{ name: string }>("select w.name from public.workspace_members m join public.workspaces w on w.id = m.workspace_id and w.kind = 'org' where m.user_id = $1 order by w.name", [who])).rows.map((r) => r.name);
const log = async (ws: string) =>
  (await pg.query<{ action: string; actor_label: string; summary: string }>("select action, actor_label, summary from public.audit_events where workspace_id = $1 order by id desc limit 3", [ws])).rows;
const notices = async (who: string) =>
  (await pg.query<{ kind: string; detail: string; actor_id: string }>("select kind, detail, actor_id::text from public.notifications where user_id = $1 and kind like 'invite_%' order by created_at desc", [who])).rows;

const client = (ws: string, by: string, name = "Harbor Mills") =>
  one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $3, 'client', $2) returning id as v", [ws, by, name]);
const matter = (ws: string, c: string, by: string, status: "intake" | "closed") =>
  one<string>("insert into public.matters (workspace_id, client_id, name, access, status, created_by) values ($1, $2, 'Lease', 'open', $4::public.matter_status, $3) returning id as v", [ws, c, by, status]);
const event = (ws: string, by: string, kind: string, from: string, c: string | null = null) =>
  one<string>(
    `insert into public.events (workspace_id, kind, title, organizer_id, starts_at, ends_at, time_zone, created_by, client_id)
     values ($1, $3::public.event_kind, 'Something', $2, now() + $4::interval, now() + $4::interval + interval '1 hour', 'America/New_York', $2, $5) returning id as v`,
    [ws, by, kind, from, c],
  );

/** Writes rows as a restore does, past the triggers that say how they come about. */
const restoring = async (write: () => Promise<void>) => {
  await pg.exec("set session_replication_role = replica");
  try {
    await write();
  } finally {
    await pg.exec("set session_replication_role = origin");
  }
};

beforeAll(async () => {
  pg = await createTestDb();
  db = testSpectorDb(pg);
  await seedTestFirm(pg);
}, 120_000);
beforeEach(async () => {
  person = await account("Morgan Reyes");
  own = await workspace(person, "Reyes Law");
});

describe("an invitation", () => {
  it("says who sent it, as what, and where the person is now", async () => {
    expect(await mine(person)).toEqual({ invitations: [], now: null });
    await invite(person);
    expect(await mine(person)).toEqual({
      invitations: [{ firm_id: firm, firm: "Marrow & Lisle LLP", role: "attorney", by: "Dana Okafor", invited_at: expect.any(String), ended: false, ask: "Dana Okafor" }],
      now: { in: "own", firm: "Reyes Law", open: {} },
    });
    const nowhere = await account("Ash Lin");
    await invite(nowhere);
    expect((await mine(nowhere)).now).toBeNull();
    await answer(nowhere, true);
    expect(await firms(nowhere)).toEqual(["Marrow & Lisle LLP"]);
  });

  it("joining makes them a member as invited, tells whoever invited them, and is in the firm's log", async () => {
    await invite(person, "staff");
    expect(await answer(person, true)).toBe("joined");
    expect(await one("select role::text as v from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, person])).toBe("staff");
    expect((await notices(dana))[0]).toEqual({ kind: "invite_joined", detail: "Morgan Reyes", actor_id: person });
    expect((await log(firm))[0]).toEqual({ action: "member.joined", actor_label: "Morgan Reyes", summary: "Morgan Reyes joined as staff" });
    expect((await mine(person)).invitations).toEqual([]);
    // A second click.
    expect(await answer(person, true)).toBe("joined");
    expect(await notices(dana).then((x) => x.filter((r) => r.actor_id === person))).toHaveLength(1);
  });

  it("declining takes it away, and the firm learns the email it typed and nothing else", async () => {
    await invite(person);
    expect(await answer(person, false)).toBe("declined");
    const email = await one<string>("select email as v from auth.users where id = $1", [person]);
    expect((await notices(dana))[0]).toEqual({ kind: "invite_declined", detail: email, actor_id: person });
    expect((await log(firm))[0]).toEqual({ action: "member.invite_declined", actor_label: email, summary: `${email} declined to join as attorney` });
    expect(await firms(person)).toEqual(["Reyes Law"]);
    expect(await answer(person, false)).toBe("gone");
    expect(await answer(person, true)).toBe("gone");
    expect((await listTeam(db, { userId: dana, firmId: firm })).some((m) => m.userId === person)).toBe(false);
    // They can be asked again.
    await invite(person);
    expect(await answer(person, true)).toBe("joined");
  });

  it("over seven days old it has ended, until somebody sends it again", async () => {
    await invite(person);
    await pg.query("update public.member_invites set invited_at = now() - interval '8 days' where user_id = $1", [person]);
    expect((await mine(person)).invitations[0]).toMatchObject({ ended: true, ask: "Dana Okafor" });
    expect(await answer(person, true)).toBe("ended");
    expect(await firms(person)).toEqual(["Reyes Law"]);
    const listed = async () => as<boolean>(dana, "select t.ended as v from public.firm_team($1) t where t.user_id = $2", [firm, person]);
    expect(await listed()).toBe(true);
    await noteInviteResent(db, { userId: dana, firmId: firm }, person);
    expect(await listed()).toBe(false);
    expect(await answer(person, true)).toBe("joined");
  });

  it("it has ended when whoever sent it may no longer give that role, and names somebody who can", async () => {
    const admin = await account("Robin Vance");
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin')", [firm, admin]);
    await invite(person, "attorney", admin);
    expect((await mine(person)).invitations[0]).toMatchObject({ ended: false, by: "Robin Vance", ask: "Robin Vance" });
    await changeTeamRole(db, { userId: dana, firmId: firm }, admin, "attorney");
    expect((await mine(person)).invitations[0]).toMatchObject({ ended: true, by: "Robin Vance", ask: "Dana Okafor" });
    expect(await answer(person, true)).toBe("ended");
  });

  it("is only the invited person's to read or answer", async () => {
    await invite(person);
    expect((await mine(sam)).invitations).toEqual([]);
    expect(await answer(sam, false)).toBe("gone");
    expect((await mine(person)).invitations).toHaveLength(1);
    await expect(asAnon(pg, (tx) => tx.query("select public.my_invitations()"))).rejects.toThrow(/Sign in first/);
    await expect(asAnon(pg, (tx) => tx.query("select public.answer_invitation($1, true)", [firm]))).rejects.toThrow(/Sign in first/);
    for (const fn of ["private.open_work(array[]::uuid[])", `private.standing_now('${sam}')`]) await expect(as(sam, `select ${fn} as v`)).rejects.toThrow(/permission denied/);
    await expect(as(sam, "select public.paused_firm('address', 'x') as v")).rejects.toThrow(/only the server/);
  });
});

describe("one firm at a time", () => {
  it("in a firm with other people, they're told who can take them off, and joining changes nothing", async () => {
    const boss = await account("Kit Olsen");
    const theirs = await workspace(boss, "Olsen PLLC");
    const worker = await account("Ira Moss");
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [theirs, worker]);
    await invite(worker);
    expect((await mine(worker)).now).toEqual({ in: "firm", firm: "Olsen PLLC", only_owner: false, ask: ["Kit Olsen"] });
    expect(await answer(worker, true)).toBe("in_a_firm");
    expect(await firms(worker)).toEqual(["Olsen PLLC"]);
    // Its only owner has to make somebody else one first.
    await invite(boss);
    expect((await mine(boss)).now).toEqual({ in: "firm", firm: "Olsen PLLC", only_owner: true, ask: [] });
    expect(await answer(boss, true)).toBe("in_a_firm");
    // Once they're out, they may.
    await removeTeamMember(db, { userId: boss, firmId: theirs }, worker);
    expect(await answer(worker, true)).toBe("joined");
  });

  it("a caller who may not add members learns nothing by trying", async () => {
    // Refused by the table's own rule, whether or not the person is in a firm and whether or not the workspace is set aside.
    const add = (ws: string, who: string) => refusal(as(dana, "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'staff') returning true as v", [ws, who]));
    const said = [await add(firm, person), await add(own, person), await add(firm, await account("Ira Moss"))];
    expect(new Set(said).size).toBe(1);
    expect(said[0]).toMatch(/row-level security|permission denied/);
    for (const f of ["private.open_work(array[$1]::uuid[])", "private.standing_now($1)"]) expect(await refusal(as(dana, `select ${f} as v`, [person]))).toMatch(/only the database/);
  });

  it("nobody is put in a second firm, by the server either, and whoever is in one already may be added to it again", async () => {
    const add = (ws: string, who: string) => pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'staff') on conflict (workspace_id, user_id) do nothing", [ws, who]);
    expect(await refusal(add(firm, person))).toMatch(/They are in another firm/);
    expect(await refusal(add(own, person))).toBe("ok");
    expect(await refusal(workspace(person, "A second one"))).toMatch(/They are in another firm/);
  });

  it("a first sign-in that would put them in a second firm goes on without it", async () => {
    const fresh = randomUUID();
    await createUser(pg, fresh, `fresh.${++n}@elsewhere.example`);
    await invite(fresh);
    await workspace(fresh, "Made meanwhile");
    await pg.query("update auth.users set last_sign_in_at = clock_timestamp() where id = $1", [fresh]);
    expect(await firms(fresh)).toEqual(["Made meanwhile"]);
    expect((await mine(fresh)).invitations).toHaveLength(1);
  });
});

/** Every table that says which workspace a row is in, and its rows for this one. The log, and the record of what was on their public page and when, are looked at by themselves. */
const everything = async (ws: string) => {
  const tables = (
    await pg.query<{ t: string }>(
      `select c.table_name as t from information_schema.columns c join pg_tables p on p.schemaname = 'public' and p.tablename = c.table_name
       where c.table_schema = 'public' and c.column_name = 'workspace_id' and c.table_name not in ('audit_events', 'memberships_aside', 'member_profile_versions') order by 1`,
    )
  ).rows.map((r) => r.t);
  const all: Record<string, Row[]> = {};
  for (const t of tables) {
    const rows = (await pg.query<{ v: Row }>(`select to_jsonb(x) as v from public.${t} x where x.workspace_id = $1 order by to_jsonb(x)::text`, [ws])).rows;
    if (rows.length) all[t] = rows.map((r) => r.v);
  }
  all.workspaces = (await pg.query<{ v: Row }>("select to_jsonb(x) as v from public.workspaces x where x.id = $1", [ws])).rows.map((r) => r.v);
  all.channel_prefs = (await pg.query<{ v: Row }>("select to_jsonb(x) as v from public.channel_prefs x join public.channels c on c.id = x.channel_id where c.workspace_id = $1 order by 1", [ws])).rows.map((r) => r.v);
  all.connector_links = (await pg.query<{ v: Row }>("select to_jsonb(x) as v from public.connector_links x where x.firm_id = $1 order by 1", [ws])).rows.map((r) => r.v);
  return all;
};

/** The tables that go when somebody leaves a firm. */
const personal = async () =>
  (await pg.query<{ t: string }>("select conrelid::regclass::text as t from pg_constraint where contype = 'f' and confrelid = 'public.member_anchors'::regclass order by 1")).rows.map((r) => r.t);

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const secret = () => randomBytes(32).toString("hex");

/** A workspace with something in every table that hangs off its member, a public page and its links. */
async function furnish() {
  const c = await client(own, person);
  const m = await matter(own, c, person, "closed");
  await pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'lead', $3) on conflict do nothing", [m, own, person]);
  await event(own, person, "meeting", "2 days");
  const general = await one<string>("select id as v from public.channels where workspace_id = $1 and kind = 'general'", [own]);
  const closed = await one<string>("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'private', 'only-me', $2) returning id as v", [own, person]);
  await pg.query("insert into public.channel_members (channel_id, workspace_id, user_id, role) values ($1, $2, $3, 'manager') on conflict do nothing", [closed, own, person]);
  const section = await one<string>("insert into public.sidebar_sections (workspace_id, user_id, name, position) values ($1, $2, 'Mine', 1) returning id as v", [own, person]);
  await pg.query("insert into public.channel_prefs (channel_id, user_id, muted, section_id) values ($1, $2, true, $3)", [closed, person, section]);
  const word = await one<string>("insert into public.channel_messages (workspace_id, channel_id, author_id, body, body_text) values ($1, $2, $3, '{\"type\":\"doc\"}', 'A word') returning id as v", [own, general, person]);
  for (const [sql, extra] of [
    ["insert into public.thread_follows (workspace_id, user_id, parent_id, channel_id) values ($1, $2, $3, $4) on conflict do nothing", [word, general]],
    ["insert into public.calendar_list (workspace_id, user_id, calendar, color) values ($1, $2, 'me', 'teal') on conflict do nothing", []],
    ["insert into public.calendar_preferences (workspace_id, user_id, week_start) values ($1, $2, 1) on conflict do nothing", []],
    ["insert into public.calendar_settings (workspace_id, user_id, time_zone) values ($1, $2, 'America/Denver') on conflict do nothing", []],
    ["insert into public.follows (workspace_id, user_id, object, record_id) values ($1, $2, 'client', $3) on conflict do nothing", [c]],
    ["insert into public.integration_updates (workspace_id, user_id, tool, account, chosen) values ($1, $2, 'hubspot', '123', '{}')", []],
    ["insert into public.member_presence (workspace_id, user_id, state) values ($1, $2, 'away')", []],
    ["insert into public.member_status (workspace_id, user_id, text) values ($1, $2, 'In court')", []],
    ["insert into public.message_prefs (workspace_id, user_id, notify) values ($1, $2, 'mentions') on conflict do nothing", []],
    ["insert into public.notification_preferences (workspace_id, user_id, mentions) values ($1, $2, false) on conflict do nothing", []],
    ["insert into public.notifications (workspace_id, user_id, kind, detail) values ($1, $2, 'tool_stopped', 'hubspot')", []],
  ] as [string, unknown[]][]) {
    await pg.query(sql, [own, person, ...extra]);
  }
  await pg.query(
    `insert into public.member_profile_versions (user_id, workspace_id, slug, status, visibility, content)
     select $1, $2, $3, 'published', 'public', '{"kind":"lawyer","name":"Morgan Reyes"}'`,
    [person, own, `morgan-reyes-${n}`],
  );
  await pg.query("insert into public.member_profiles (user_id, open_to_requests) values ($1, true) on conflict (user_id) do update set open_to_requests = true", [person]);
  await pg.query("update public.member_profiles set visibility = 'public', slug = $2 where user_id = $1", [person, `morgan-reyes-${n}`]);
  const link = secret();
  await pg.query("insert into public.connector_links (token_hash, kind, owner_id, firm_id) values ($1, 'member', $2, $3)", [sha(link), person, own]);
  await pg.query(
    `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by) values ($1, 'published', '#2457f5', 'inter', $3, 'Reyes Law', $2)`,
    [own, person, `reyes-${n}`],
  );
  return { c, m, link, address: `reyes-${n}`, slug: `morgan-reyes-${n}` };
}

describe("a workspace set aside", () => {
  it("changes nothing in it, opens for nobody, and comes back exactly as it was when they leave the firm", async () => {
    await furnish();
    const before = await everything(own);
    // Nothing here is empty, or the comparison would say nothing about it.
    for (const t of await personal()) expect(before[t]?.length ?? 0, t).toBeGreaterThan(0);
    await invite(person);
    expect(await answer(person, true)).toBe("joined");
    expect(await firms(person)).toEqual(["Marrow & Lisle LLP"]);
    const { workspace_members: seat, ...rest } = before;
    expect(await everything(own)).toEqual(rest);
    // Theirs, and shut to them as well.
    for (const t of ["clients", "matters", "events", "channels", "channel_messages"]) expect(await as(person, `select count(*)::int as v from public.${t} where workspace_id = $1`, [own]), t).toBe(0);
    expect((await log(own))[0]).toEqual({ action: "workspace.set_aside", actor_label: "Morgan Reyes", summary: "Set the workspace aside to join Marrow & Lisle LLP" });

    await remove(person);
    expect(await firms(person)).toEqual(["Reyes Law"]);
    expect((await everything(own)).workspace_members).toEqual(seat);
    expect(await everything(own)).toEqual(before);
    expect(await one("select count(*)::int as v from public.memberships_aside where user_id = $1", [person])).toBe(0);
    // In nobody's name at the firm they left.
    expect((await log(own))[0]).toEqual({ action: "workspace.brought_back", actor_label: "Spector", summary: "Brought the workspace back: its owner is in no other firm" });
    expect(await as(person, "select count(*)::int as v from public.clients where workspace_id = $1", [own])).toBe(1);
    // And again.
    await invite(person);
    expect(await answer(person, true)).toBe("joined");
    await remove(person);
    expect(await everything(own)).toEqual(before);
  });

  it("their public page comes down with it, and goes up again as it was, each time kept in the record", async () => {
    const { slug } = await furnish();
    const copies = async () =>
      (await pg.query<{ status: string; slug: string; name: string; up: boolean; was: boolean }>(
        "select status, slug, content ->> 'name' as name, live_from is not null and live_until is null as up, live_until is not null as was from public.member_profile_versions where user_id = $1 order by submitted_at", [person])).rows;
    const listed = { slug, name: "Morgan Reyes" };
    await invite(person);
    expect(await answer(person, true)).toBe("joined");
    expect(await copies()).toEqual([{ ...listed, status: "withdrawn", up: false, was: true }]);
    await remove(person);
    expect(await copies()).toEqual([
      { ...listed, status: "withdrawn", up: false, was: true },
      { ...listed, status: "published", up: true, was: false },
    ]);
    expect(await one("select workspace_id as v from public.member_profile_versions where user_id = $1 and status = 'published'", [person])).toBe(own);
  });

  it("they publish a page at the firm meanwhile, and only one is ever up", async () => {
    await furnish();
    const up = async () => (await pg.query<{ ws: string }>("select workspace_id as ws from public.member_profile_versions where user_id = $1 and status = 'published'", [person])).rows.map((r) => r.ws);
    await invite(person);
    expect(await answer(person, true)).toBe("joined");
    await as(person, "select status as v from public.publish_member_profile($1)", [firm]);
    expect(await up()).toEqual([firm]);
    // It names a firm they've left, so it goes, and their own is back.
    await remove(person);
    expect(await up()).toEqual([own]);
    // Whatever is up as the workspace comes back stays up.
    await invite(person);
    await answer(person, true);
    const elsewhere = await workspace(await account("Ira Moss"), "Moss PLLC");
    await pg.query("insert into public.member_profile_versions (user_id, workspace_id, slug, status, visibility, content) values ($1, $2, 'kept-up', 'published', 'public', '{}')", [person, elsewhere]);
    await remove(person);
    expect(await up()).toEqual([elsewhere]);
  });

  it("their page stays down when they've chosen since to keep their profile to their firm", async () => {
    await furnish();
    await invite(person);
    await answer(person, true);
    await pg.query("update public.member_profiles set visibility = 'firm' where user_id = $1", [person]);
    await remove(person);
    expect(await one("select count(*)::int as v from public.member_profile_versions where user_id = $1 and status = 'published'", [person])).toBe(0);
  });

  it("comes back when they leave by themselves too", async () => {
    await invite(person);
    await answer(person, true);
    await as(person, "delete from public.workspace_members where workspace_id = $1 and user_id = $2 returning true as v", [firm, person]);
    expect(await firms(person)).toEqual(["Reyes Law"]);
  });

  it("nobody joins it meanwhile, whoever it had invited, and they may once it's back", async () => {
    const helper = await account("Ira Moss");
    await invite(helper, "staff", person, own);
    await invite(person);
    await answer(person, true);
    expect((await mine(helper)).invitations[0]).toMatchObject({ firm: "Reyes Law", ended: true, ask: null });
    expect(await answer(helper, true, own)).toBe("ended");
    expect(await refusal(pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'staff')", [own, helper]))).toMatch(/set aside/);
    await remove(person);
    expect(await answer(helper, true, own)).toBe("joined");
  });

  it("they read that it's set aside, and nobody else does", async () => {
    await invite(person);
    await answer(person, true);
    const seen = (who: string) => as<number>(who, "select count(*)::int as v from public.memberships_aside");
    expect([await seen(person), await seen(dana)]).toEqual([1, 0]);
    expect(await refusal(as(person, "delete from public.memberships_aside where user_id = $1 returning true as v", [person]))).toMatch(/permission denied/);
    expect(await refusal(as(person, "select count(*)::int as v from public.member_anchors"))).toMatch(/permission denied/);
  });

  it("somebody who really leaves still takes what was theirs along", async () => {
    await invite(person);
    await answer(person, true);
    await pg.query("insert into public.member_status (workspace_id, user_id, text) values ($1, $2, 'Here')", [firm, person]);
    await remove(person);
    for (const t of ["member_anchors", "member_status", "channel_members"]) expect(await one(`select count(*)::int as v from public.${t} where workspace_id = $1 and user_id = $2`, [firm, person]), t).toBe(0);
  });

  it("every table that goes with a membership hangs off its anchor", async () => {
    expect((await pg.query("select conrelid::regclass::text as t from pg_constraint where contype = 'f' and confrelid = 'public.workspace_members'::regclass")).rows).toEqual([]);
    expect(await one("select count(*)::int as v from public.workspace_members m full join public.member_anchors a using (workspace_id, user_id) where m.user_id is null and not exists (select 1 from public.memberships_aside x where x.workspace_id = a.workspace_id and x.user_id = a.user_id) or a.user_id is null")).toBe(0);
  });
});

describe("work that has to be finished first", () => {
  const open = async () => ((await mine(person)).now as { open: Record<string, number> }).open;

  it("an open matter, a date to come, an agreement out, an unpaid invoice, or a retainer asked for", async () => {
    await invite(person);
    const c = await client(own, person);
    const m = await matter(own, c, person, "intake");
    await matter(own, c, person, "intake");
    await matter(own, c, person, "closed");
    const deleted = await matter(own, c, person, "intake");
    await pg.query("update public.matters set deleted_at = now(), deleted_by = $2 where id = $1", [deleted, person]);
    expect(await open()).toEqual({ matters: 2 });
    expect(await answer(person, true)).toBe("open_work");
    expect(await firms(person)).toEqual(["Reyes Law"]);
    await pg.query("update public.matters set status = 'closed' where workspace_id = $1 and deleted_at is null", [own]);
    expect(await open()).toEqual({});

    // A deadline to come, until it's done; a consultation; a meeting with a client. Not lunch, nor what's over.
    const deadline = await event(own, person, "deadline", "5 days");
    await event(own, person, "deadline", "-5 days");
    await event(own, person, "consultation", "1 day");
    await event(own, person, "meeting", "1 day", c);
    await event(own, person, "meeting", "1 day");
    expect(await open()).toEqual({ dates: 3 });
    await pg.query("update public.events set done_at = now(), done_by = $2 where id = $1", [deadline, person]);
    expect(await open()).toEqual({ dates: 2 });
    await pg.query("update public.events set deleted_at = now(), deleted_by = $2 where workspace_id = $1 and kind <> 'deadline'", [own, person]);
    expect(await open()).toEqual({});

    // Written as a restore writes them: how they come to be sent or paid is for their own tests.
    const agreement = (status: string, expires: string | null = null) =>
      pg.query(
        `insert into public.agreements (workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by, status, sent_at, expires_at, completed_at)
         values ($1, $2, $3, 'Lease', $4, $4, $4, $5, case when $5 <> 'draft' then now() - interval '9 days' end, now() + $6::interval,
                 case when $5 = 'completed' then now() end)`,
        [own, c, m, person, status, expires],
      );
    const invoice = (k: number, status: "open" | "paid") =>
      pg.query(
        `insert into public.invoices (workspace_id, client_id, matter_id, status, subtotal_cents, total_cents, amount_due_cents, amount_paid_cents, issued_on, due_on, number, number_year, number_sequence, created_by, finalized_at)
         values ($1, $2, $3, $4::public.invoice_status, 100, 100, case when $4 = 'open' then 100 else 0 end, case when $4 = 'open' then 0 else 100 end, current_date, current_date, 'R-' || $5::int, 2026, $5::int, $6, now())`,
        [own, c, m, status, k, person],
      );
    await restoring(async () => {
      for (const [status, expires] of [["draft"], ["sent"], ["viewed", "2 days"], ["sent", "-1 day"], ["completed"], ["declined"]] as [string, string?][]) await agreement(status, expires ?? null);
      await invoice(1, "open");
      await invoice(2, "paid");
    });
    expect(await open()).toEqual({ agreements: 2, invoices: 1 });
    // A client's credit, and a payment their bank may take back.
    const some = randomUUID();
    await restoring(async () => {
      await pg.query("insert into public.client_credits (workspace_id, invoice_id, payment_id, credit_note_id, amount_cents, left_cents, kept_on) values ($1, $2, $2, $2, 100, 40, current_date), ($1, $2, $3, $2, 100, 0, current_date)", [own, some, randomUUID()]);
      await pg.query("insert into public.payment_disputes (workspace_id, invoice_id, payment_id, provider_id, reason, amount_cents, opened_on, respond_by) values ($1, $2, $2, $3, 'general', 100, current_date, current_date)", [own, some, `dp-${some}`]);
    });
    expect(await open()).toEqual({ agreements: 2, invoices: 1, credits: 1, disputes: 1 });
    await restoring(async () => {
      for (const t of ["client_credits", "payment_disputes"]) await pg.query(`delete from public.${t} where workspace_id = $1`, [own]);
    });
    await restoring(async () => {
      await pg.query("update public.agreements set status = 'declined' where status in ('sent', 'viewed') and workspace_id = $1", [own]);
      await pg.query("update public.invoices set status = 'paid', amount_paid_cents = 100, amount_due_cents = 0, paid_at = now() where workspace_id = $1", [own]);
    });

    await pg.query("insert into public.retainer_requests (workspace_id, matter_id, amount_cents, asked_on, due_on, idempotency_key, created_by) values ($1, $2, 500000, current_date, current_date, gen_random_uuid(), $3)", [own, m, person]);
    expect(await open()).toEqual({ retainers: 1 });
    expect(await answer(person, true)).toBe("open_work");
    await pg.query("update public.retainer_requests set status = 'canceled', canceled_at = now() where workspace_id = $1", [own]);
    expect(await answer(person, true)).toBe("joined");
  });
});

describe("people who wrote to it and have had no answer", () => {
  it("are counted, forms and requests alike, and stop nobody joining", async () => {
    const { slug } = await furnish();
    await invite(person);
    const waiting = async () => ((await mine(person)).now as { unanswered: number }).unanswered;
    expect(await waiting()).toBe(0);
    const request = await server<string>("select public.request_consultation($1, 'Pat Doe', $2, null, 'A question about a lease.') as v", [slug, `pat.${++n}@example.com`]);
    const c = await one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'person', 'Sam Vale', 'lead', $2) returning id as v", [own, person]);
    const form = await one<string>("insert into public.intake_inquiries (id, workspace_id, client_id, kind, name, summary, possible_conflict, matches_client) values (gen_random_uuid(), $1, $2, 'person', 'Sam Vale', 'A lease', false, false) returning id as v", [own, c]);
    expect(await waiting()).toBe(2);
    await pg.query("update public.profile_requests set status = 'declined', answered_at = now() where id = $1", [request]);
    expect(await waiting()).toBe(1);
    await as(person, "update public.intake_inquiries set review = 'clear' where id = $1 returning true as v", [form]);
    expect(await waiting()).toBe(0);
    await pg.query("update public.profile_requests set status = 'new', answered_at = null where id = $1", [request]);
    expect(await answer(person, true)).toBe("joined");
  });
});

describe("a private event moved to a day to come", () => {
  const LEE = randomUUID();
  const set = (e: string, sql: string, params: unknown[] = []) => as(dana, `update public.events set ${sql} where id = $1 returning true as v`, [e, ...params]);
  const move = (e: string, to: string) => set(e, "starts_at = now() + $2::interval, ends_at = now() + $2::interval + interval '1 hour'", [to]);
  const guests = async (e: string) => (await pg.query<{ user_id: string }>("select user_id::text from public.event_guests where event_id = $1", [e])).rows.map((r) => r.user_id).sort();
  const ask = (e: string, who: string) => as(dana, "insert into public.event_guests (event_id, workspace_id, user_id) values ($1, $2, $3) returning true as v", [e, firm, who]);
  const made = async (visibility: string) => {
    const e = await event(firm, dana, "meeting", "-3 days");
    await set(e, "visibility = $2", [visibility]);
    await ask(e, LEE);
    return e;
  };
  const leaveAndJoin = async () => {
    await remove(LEE);
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, LEE]);
  };
  beforeAll(async () => {
    await createUser(pg, LEE, "lee.park@elsewhere.example");
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, LEE]);
  });

  it("keeps only guests asked since they joined, and can ask the others again", async () => {
    const e = await made("private");
    await ask(e, sam);
    await leaveAndJoin();
    await move(e, "-2 days");
    expect(await guests(e)).toEqual([LEE, sam].sort());
    await move(e, "2 days");
    expect(await guests(e)).toEqual([sam]);
    await ask(e, LEE);
    await move(e, "4 days");
    expect(await guests(e)).toEqual([LEE, sam].sort());
  });

  it("an event the whole firm sees keeps its list, until it's made private", async () => {
    const e = await made("default");
    await leaveAndJoin();
    await move(e, "2 days");
    expect(await guests(e)).toEqual([LEE]);
    await set(e, "visibility = 'private'");
    expect(await guests(e)).toEqual([]);
  });
});

describe("its links", () => {
  it("open nothing while it's set aside, say whose they are, and work again once it's back; what's finished still opens", async () => {
    const { c, m, link, address, slug } = await furnish();
    // One of each that's finished, and one that isn't: called off, so that it doesn't stop them joining.
    const [paid, canceled, invoicePaid, invoiceVoid, signed, voided, copy] = Array.from({ length: 7 }, secret) as [string, string, string, string, string, string, string];
    await restoring(async () => {
      for (const [status, token] of [["paid", paid], ["canceled", canceled]] as const) {
        const r = await one<string>(
          `insert into public.retainer_requests (workspace_id, matter_id, amount_cents, received_cents, status, paid_at, asked_on, due_on, idempotency_key, created_by)
           values ($1, $2, 500, case when $4 = 'paid' then 500 else 0 end, $4, case when $4 = 'paid' then now() end, current_date, current_date, gen_random_uuid(), $3) returning id as v`,
          [own, m, person, status],
        );
        await pg.query("insert into public.retainer_pay_links (retainer_id, workspace_id, token_hash) values ($1, $2, sha256(convert_to($3, 'UTF8')))", [r, own, token]);
      }
      let seq = 0;
      for (const [status, token] of [["paid", invoicePaid], ["void", invoiceVoid]] as const) {
        const i = await one<string>(
          `insert into public.invoices (workspace_id, client_id, matter_id, status, subtotal_cents, total_cents, amount_due_cents, amount_paid_cents, issued_on, due_on, number, number_year, number_sequence, created_by, finalized_at, paid_at, voided_at)
           values ($1, $2, $3, $5::public.invoice_status, 100, 100, case when $5 = 'paid' then 0 else 100 end, case when $5 = 'paid' then 100 else 0 end, current_date, current_date, 'R-' || $6::int, 2026, $6, $4, now(),
                   case when $5 = 'paid' then now() end, case when $5 = 'void' then now() end) returning id as v`,
          [own, c, m, person, status, ++seq],
        );
        await pg.query("insert into public.invoice_pay_links (invoice_id, workspace_id, token_hash) values ($1, $2, sha256(convert_to($3, 'UTF8')))", [i, own, token]);
      }
      for (const [status, token] of [["completed", signed], ["voided", voided]] as const) {
        const a = await one<string>(
          `insert into public.agreements (workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by, status, sent_at, completed_at, voided_at, sent_content, content_hash)
           values ($1, $2, $3, 'Lease', $4, $4, $4, $5, now(), case when $5 = 'completed' then now() end, case when $5 = 'voided' then now() end, '{"type":"doc","content":[]}', repeat('a', 64)) returning id as v`,
          [own, c, m, person, status],
        );
        const people = status === "completed" ? ([["token_hash", token, "signer"], ["copy_token_hash", copy, "cc"]] as const) : ([["token_hash", token, "signer"]] as const);
        for (const [column, key, role] of people)
          await pg.query(`insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, status, completed_at, ${column}) values ($1, $2, 'Pat Doe', $3, $4, 'signed', now(), $5)`, [a, own, `${role}@example.com`, role, sha(key)]);
      }
    });
    const opens = async (sql: string, key: string) => (await server(`select ${sql} as v`, [key])) !== null;
    const finished = async () => ({
      signed: await opens("public.agreement_for_signing($1)", signed),
      copy: await opens("public.agreement_copy($1)", copy),
      invoice: await opens("public.pay_page($1)", invoicePaid),
      retainer: await opens("public.retainer_page($1)", paid),
    });
    const rest = async () => ({
      agreement: await opens("public.agreement_for_signing($1)", voided),
      invoice: await opens("public.pay_page($1)", invoiceVoid),
      retainer: await opens("public.retainer_page($1)", canceled),
      intake: await opens("public.intake_form($1)", address),
      portal: await opens("public.portal_firm($1)", address),
      request: (await server("select public.request_consultation($1, 'Pat Doe', $2, null, 'A question about a lease.') as v", [slug, `pat.${++n}@example.com`])) !== null,
      page: (await one("select count(*)::int as v from public.member_profile_versions where slug = $1 and status = 'published'", [slug])) === 1,
    });
    const paused = (kind: string, key: string) => server<string | null>("select public.paused_firm($1, $2) as v", [kind, key]);
    const theirs = [["address", ` ${address.toUpperCase()} `], ["pay", canceled], ["pay", invoiceVoid], ["sign", voided], ["assistant", sha(link)]] as const;
    const said = () => Promise.all(theirs.map(([kind, key]) => paused(kind, key)));
    const nothing = async () => {
      for (const [kind, key] of [["pay", paid], ["pay", invoicePaid], ["sign", signed], ["address", "nobody"], ["sign", secret()], ["pay", ""]] as const) expect(await paused(kind, key), kind).toBeNull();
    };
    const every = { agreement: true, invoice: true, retainer: true, intake: true, portal: true, request: true, page: true };
    const all = { signed: true, copy: true, invoice: true, retainer: true };
    expect([await finished(), await rest(), await said()]).toEqual([all, every, theirs.map(() => null)]);
    await nothing();

    await invite(person);
    expect((await mine(person)).now).toMatchObject({ in: "own", open: {}, unanswered: 1 });
    expect(await answer(person, true)).toBe("joined");
    expect(await finished()).toEqual(all);
    expect(await rest()).toEqual({ agreement: false, invoice: false, retainer: false, intake: false, portal: false, request: false, page: false });
    expect(await said()).toEqual(theirs.map(() => "Reyes Law"));
    await nothing();

    await remove(person);
    expect([await finished(), await rest(), await said()]).toEqual([all, every, theirs.map(() => null)]);
  });
});
