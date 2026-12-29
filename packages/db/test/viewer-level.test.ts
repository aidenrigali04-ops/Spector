import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { asUser, createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Firm setup slice 4b, turned on: giving a share to view or to work on, changing one to the other, what's let go and
 * what's left to give on when it narrows, and asking to work on what they can view. What a viewer can't change is
 * view-only.test.ts.
 */
const { dana, sam } = SEED.people;
const firm = SEED.firmId;
const ALEX = "5eed0000-0000-4000-8000-0000000a1e00"; // attorney, on no matter's team
const MORGAN = "5eed0000-0000-4000-8000-00000000a6a0"; // admin

let pg: TestPg;
let db: SpectorDb;
let n = 0;
type Refusal = Error & { code?: string; hint?: string };
const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows[0]?.v as T);
const list = async <T>(who: string, sql: string, params: unknown[] = []) => (await asUser(pg, who, (tx) => tx.query<T>(sql, params))).rows;
const hint = (p: Promise<unknown>) => p.then(() => "ok", (e: Refusal) => e.hint ?? `${e.code} ${e.message}`);

const client = () => one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id as v", [firm, `Marlowe Freight ${++n}`, dana]);
const matter = (c: string, access = "team") =>
  one<string>("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, $3, $4, $5, $5) returning id as v", [firm, c, `Matter ${++n}`, access, dana]);
const task = (at: { m?: string; c?: string }, title: string, who = ALEX, by: string = dana) =>
  one<string>(
    "insert into public.tasks (workspace_id, matter_id, client_id, title, assignee_id, created_by, due_at) values ($1, $2, $3, $4, $5, $6, '2031-03-04T15:00:00Z') returning id as v",
    [firm, at.m ?? null, at.c ?? null, title, who, by]);
const share = (m: string, level: "member" | "viewer", o: { who?: string; by?: string; until?: string } = {}) =>
  as<string>(o.by ?? dana, "select public.share_matter($1, $2, $3::timestamptz, p_level => $4) as v", [m, o.who ?? ALEX, o.until ?? null, level]);
const shareClient = (c: string, level: "member" | "viewer", who = ALEX) => as<string>(dana, "select public.share_client($1, $2, p_level => $3) as v", [c, who, level]);
const setLevel = (g: string, level: string, by: string = dana) => as<string>(by, "select public.set_share_level($1, $2) as v", [g, level]);
const ask = (m: string, note: string | null = null, who = ALEX) => as(who, "select public.request_matter_access($1, $2) as v", [m, note]);
const decide = (r: string, approve: boolean, level = "member") => as<string>(dana, "select public.decide_access_request($1, $2, p_level => $3) as v", [r, approve, level]);
const pending = (m: string) => one<string>("select id as v from public.access_requests where matter_id = $1 and requester_id = $2 and status = 'pending'", [m, ALEX]);
const asked = (id: string) => one<string>("select status || coalesce(' ' || outcome, '') || case when to_work then ' to work' else '' end as v from public.access_requests where id = $1", [id]);
/** What they can do with a matter: open it, and add a task to it. */
const can = async (m: string, who = ALEX) => {
  const reads = (await list(who, "select 1 from public.matters where id = $1", [m])).length === 1;
  const works = await hint(as(who, "insert into public.tasks (workspace_id, matter_id, title) values ($1, $2, 'Read it') returning id as v", [firm, m]));
  return works === "ok" ? "work" : reads && works === "view_only" ? "view" : reads ? works : "nothing";
};
const standing = (m: string, who = ALEX) =>
  pg.query<{ id: string; level: string; ends_at: Date | null; note: string | null }>("select id, level, ends_at, note from public.access_grants where matter_id = $1 and grantee_id = $2 and revoked_at is null", [m, who]).then((r) => r.rows);
const told = (who: string, m: string) =>
  pg.query<{ v: string }>("select kind || case when read_at is null then '' else ' (read)' end as v from public.notifications where user_id = $1 and record_id = $2 order by created_at, kind", [who, m]).then((r) => r.rows.map((x) => x.v));
const trail = (m: string) => pg.query<{ v: string }>("select summary as v from public.audit_events where matter_id = $1 and action like 'access.%' order by id", [m]).then((r) => r.rows.map((x) => x.v));

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, ALEX, "alex.chen@viewer-level.example");
  await createUser(pg, MORGAN, "morgan.lee@viewer-level.example");
  await pg.query("update public.profiles set display_name = case id when $1 then 'Alex Chen' else 'Morgan Lee' end where id in ($1, $2)", [ALEX, MORGAN]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'admin')", [firm, ALEX, MORGAN]);
}, 120_000);

describe("sharing", () => {
  it("lets them view or work on a matter, as whoever shares it says; left out, they work on it", async () => {
    const [viewed, worked, plain] = [await matter(await client()), await matter(await client()), await matter(await client())];
    await share(viewed, "viewer", { until: "2031-06-30T23:59:59Z" });
    await share(worked, "member");
    await as(dana, "select public.share_matter($1, $2) as v", [plain, ALEX]);
    expect([await can(viewed), await can(worked), await can(plain)]).toEqual(["view", "work", "work"]);
    expect((await trail(viewed))[0]).toMatch(/ with Alex Chen to view until 2031-06-30$/);
    expect((await trail(worked))[0]).toMatch(/ with Alex Chen$/);
    expect(await told(ALEX, viewed)).toEqual(["share"]);
    expect(await hint(as(dana, "select public.share_matter($1, $2, p_level => 'owner') as v", [plain, ALEX]))).toBe("access_level");
  });

  it("of a client lets them view its matters, later ones too, and work on one that's shared for that", async () => {
    const c = await client();
    const [first, worked] = [await matter(c), await matter(c)];
    await shareClient(c, "viewer");
    await share(worked, "member");
    const later = await matter(c);
    expect([await can(first), await can(later), await can(worked), await can(await matter(c, "walled"))]).toEqual(["view", "view", "work", "nothing"]);
  });

  it("to view is refused for whoever works on it anyway, and says why", async () => {
    const c = await client();
    const m = await matter(c);
    expect(await hint(share(m, "viewer", { who: MORGAN }))).toBe("access_works_already");
    expect(await hint(shareClient(c, "viewer", MORGAN))).toBe("access_works_already");
    await shareClient(c, "member");
    expect(await hint(share(m, "viewer"))).toBe("access_works_already");
    expect(await can(m)).toBe("work");
  });
});

describe("changing a share", () => {
  it("keeps its last day and its note, and what it was stays on record", async () => {
    const m = await matter(await client());
    const first = await as<string>(dana, "select public.share_matter($1, $2, '2031-06-30T23:59:59Z', 'While Priya is out') as v", [m, ALEX]);
    const narrowed = await setLevel(first, "viewer");
    expect(await can(m)).toBe("view");
    const widened = await setLevel(narrowed, "member");
    expect(await can(m)).toBe("work");
    expect(await standing(m)).toEqual([{ id: widened, level: "member", ends_at: new Date("2031-06-30T23:59:59Z"), note: "While Priya is out" }]);
    expect(await one("select string_agg(level, ', ' order by created_at) as v from public.access_grants where matter_id = $1", [m])).toBe("member, viewer, member");
    expect((await trail(m)).slice(1)).toEqual([expect.stringMatching(/^Changed Alex Chen's share of Matter \d+ to view only$/), expect.stringMatching(/^Let Alex Chen work on Matter \d+$/)]);
    // One notice stands: the latest share's.
    expect(await told(ALEX, m)).toEqual(["share"]);
    expect(await setLevel(widened, "member")).toBe(widened);
  });

  it("is for whoever may share: not for the person it's given to, a colleague, or somebody else's firm", async () => {
    const c = await client();
    const m = await matter(c);
    const [g, whole] = [await share(m, "viewer"), await shareClient(c, "viewer")];
    for (const who of [ALEX, sam]) expect([await hint(setLevel(g, "member", who)), await hint(setLevel(whole, "member", who))]).toEqual(["access_not_allowed", "access_not_allowed"]);
    // A matter's lead shares it, and not all of its client's.
    const led = await one<string>("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Led by Sam', 'team', $3, $3) returning id as v", [firm, c, sam]);
    const theirs = await share(led, "viewer", { by: sam });
    expect(await hint(setLevel(theirs, "member", sam))).toBe("ok");
    expect(await hint(setLevel(whole, "member", MORGAN))).toBe("ok");
  });

  it("that's been changed, ended or run out is refused, and so is one from before they left and came back", async () => {
    const [changed, ended, over, back] = [await matter(await client()), await matter(await client()), await matter(await client()), await matter(await client())];
    const stale = await share(changed, "member");
    await setLevel(stale, "viewer");
    const gone = await share(ended, "member");
    await as(dana, "select public.revoke_access_grant($1) as v", [gone]);
    const late = await share(over, "member");
    await pg.query("update public.access_grants set created_at = now() - interval '2 days', ends_at = now() - interval '1 minute' where id = $1", [late]);
    const before = await share(back, "viewer");
    await pg.query("update public.access_grants set created_at = now() - interval '30 days' where id = $1", [before]);
    for (const g of [stale, gone, late, before]) expect(await hint(setLevel(g, "member"))).toBe("access_decided");
    expect([await can(changed), await can(back)]).toEqual(["view", "nothing"]);
  });
});

describe("narrowing a share", () => {
  const doc = (m: string) =>
    one<string>(
      `insert into public.documents (workspace_id, client_id, matter_id, title, content, owner_id, general_role, created_by)
       values ($1, (select client_id from public.matters where id = $2::uuid), $2, 'Lease', '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb, $3, 'editor', $3) returning id as v`, [firm, m, dana]);
  const editing = (id: string, who: string) => pg.query("insert into public.document_locks (document_id, holder_id) values ($1, $2)", [id, who]);
  const wants = (id: string, who: string) => pg.query("insert into public.document_edit_requests (document_id, requester_id) values ($1, $2)", [id, who]);

  it("lets go of what they were editing there, and of nothing else", async () => {
    const [m, other] = [await matter(await client()), await matter(await client())];
    const g = await share(m, "member");
    await share(other, "member");
    const [theirs, colleagues, elsewhere, waiting] = [await doc(m), await doc(m), await doc(other), await doc(m)];
    await editing(theirs, ALEX);
    await editing(colleagues, sam);
    await editing(elsewhere, ALEX);
    await editing(waiting, dana);
    await wants(waiting, ALEX);
    await setLevel(g, "viewer");
    const held = await pg.query<{ v: string }>("select document_id as v from public.document_locks where document_id = any ($1)", [[theirs, colleagues, elsewhere, waiting]]);
    expect(held.rows.map((r) => r.v).sort()).toEqual([colleagues, elsewhere, waiting].sort());
    expect(await one("select count(*)::int as v from public.document_edit_requests where document_id = $1 and answered_at is null", [waiting])).toBe(0);
  });

  it("lists what's still theirs to do, for whoever may give it on", async () => {
    const c = await client();
    const m = await matter(c);
    const g = await share(m, "member");
    const open = await task({ m }, "Call the clerk");
    await task({ m }, "Somebody else's", dana);
    const done = await task({ m }, "Finished");
    await pg.query("update public.tasks set completed_at = now(), completed_by = $2 where id = $1", [done, ALEX]);
    const forClient = await task({ c }, "Send the holiday card");
    const due = await one<string>(
      `insert into public.events (workspace_id, matter_id, client_id, title, kind, all_day, start_date, end_date, organizer_id, responsible_id, created_by, time_zone)
       values ($1, $2, $3, 'Answer due', 'deadline', true, '2031-03-09', '2031-03-10', $4, $5, $4, 'America/New_York') returning id as v`, [firm, m, c, dana, ALEX]);
    const left = (id: string, who: string = dana) => list<{ kind: string; id: string; title: string; due: string }>(who, "select kind, id, title, due_on::text as due from public.work_left_with_viewer($1)", [id]);
    // Nothing is left behind while they work on it.
    expect(await left(g)).toEqual([]);
    const viewing = await setLevel(g, "viewer");
    expect(await left(viewing)).toEqual([
      { kind: "task", id: open, title: "Call the clerk", due: "2031-03-04" },
      { kind: "task", id: forClient, title: "Send the holiday card", due: "2031-03-04" },
      { kind: "deadline", id: due, title: "Answer due", due: "2031-03-09" },
    ]);
    expect([await left(viewing, ALEX), await left(viewing, sam)]).toEqual([[], []]);
    // Given to somebody who works on it, it's gone from the list; never to somebody else who only views it.
    await pg.query("insert into public.matter_team (matter_id, user_id, role, added_by) values ($1, $2, 'member', $3)", [m, sam, dana]);
    const give = (to: string, tasks: string[], by: string = dana) => as<number>(by, "select public.give_work_left($1, $2, $3) as v", [viewing, to, tasks]);
    const other = await matter(c);
    const elsewhere = await task({ m: other }, "On another matter");
    // Neither back to them, to somebody who can't open it, by somebody who can't change the share, nor what isn't on the list.
    expect(await hint(give(ALEX, [open]))).toBe("access_not_a_member");
    expect(await hint(give(SEED.people.priya, [open, forClient]))).toBe("access_cant_open");
    // Nor the client's own task, while every matter of the client is closed to them.
    expect(await hint(give(SEED.people.priya, [forClient]))).toBe("access_cant_open");
    expect(await hint(give(dana, [open], sam))).toBe("access_not_a_member");
    expect(await give(sam, [elsewhere, done])).toBe(0);
    expect((await left(viewing)).length).toBe(3);
    expect(await give(sam, [open])).toBe(1);
    expect((await left(viewing)).map((w) => w.title)).toEqual(["Send the holiday card", "Answer due"]);
    expect(await give(sam, [forClient])).toBe(1);
    expect(await hint(as(dana, "update public.tasks set assignee_id = $2 where id = $1 returning id as v", [open, ALEX]))).toBe("view_only_owner");
    expect((await left(viewing)).map((w) => w.title)).toEqual(["Answer due"]);
  });
});

describe("asking to work on what they can view", () => {
  it("tells its lead, and an approval lets them work on it until its day", async () => {
    const m = await matter(await client());
    await share(m, "viewer");
    await ask(m, "I'm drafting the reply");
    await ask(m, "Again");
    const r = await pending(m);
    expect(await asked(r)).toBe("pending to work");
    expect(await told(dana, m)).toEqual(["access_request"]);
    expect(await hint(decide(r, true, "viewer"))).toBe("access_views_already");
    expect(await decide(r, true)).toBe("shared");
    expect(await can(m)).toBe("work");
    expect(await told(ALEX, m)).toEqual(["access_answer"]);
    expect((await trail(m)).slice(1)).toEqual([expect.stringMatching(/^Alex Chen asked to work on Matter/), expect.stringMatching(/^Approved Alex Chen's request to work on Matter \d+$/)]);
    // Somebody who works on it has nothing to ask.
    await ask(m);
    expect(await pending(m)).toBeUndefined();
  });

  it("declined, they still view it, and hear who declined", async () => {
    const m = await matter(await client());
    await share(m, "viewer");
    await ask(m);
    const r = await pending(m);
    await decide(r, false);
    expect([await asked(r), await can(m)]).toEqual(["declined to work", "view"]);
    expect(await one("select actor_id as v from public.notifications where access_request_id = $1 and kind = 'access_answer' and record_id = $2", [r, m])).toBe(dana);
  });

  it("is answered by changing the share itself, and told once", async () => {
    const c = await client();
    const [m, second] = [await matter(c), await matter(c)];
    const g = await shareClient(c, "viewer");
    await ask(m);
    const r = await pending(m);
    await share(second, "member");
    expect(await asked(r)).toBe("pending to work");
    await setLevel(g, "member");
    expect([await asked(r), await can(m)]).toEqual(["approved already to work", "work"]);
    expect(await one("select count(*)::int as v from public.notifications where user_id = $1 and access_request_id = $2", [ALEX, r])).toBe(0);
    expect(await told(dana, m)).toEqual(["access_request (read)"]);
    expect(await told(ALEX, c)).toEqual(["share"]);
  });

  it("follows a request to open it that was still waiting when it was shared to view", async () => {
    const m = await matter(await client());
    await ask(m, "From the docket");
    const first = await pending(m);
    expect(await asked(first)).toBe("pending");
    await share(m, "viewer");
    await ask(m, "To draft the reply");
    const second = await pending(m);
    expect([await asked(first), await asked(second)]).toEqual(["withdrawn", "pending to work"]);
    expect(await told(dana, m)).toEqual(["access_request (read)", "access_request"]);
  });

  it("isn't asked by a conflict check, and a request to open a matter can be answered with viewing it", async () => {
    const [m, other] = [await matter(await client()), await matter(await client())];
    await share(m, "viewer");
    const searched = await matter(await client(), "open");
    await pg.query(
      `insert into public.conflict_evidence (workspace_id, matter_id, checked_at, kind, record_id, hit_matter_id, source)
       select $1, $2, now(), 'client', m.client_id, m.id, jsonb_build_object('as', 'client', 'client_id', m.client_id::text) from public.matters m where m.id = any ($3)`, [firm, searched, [m, other]]);
    await as(ALEX, "select public.request_access_from_conflicts($1) as v", [searched]);
    expect(await pending(m)).toBeUndefined();
    const r = await pending(other);
    expect(await decide(r, true, "viewer")).toBe("shared");
    expect([await asked(r), await can(other)]).toEqual(["approved shared", "view"]);
    expect((await trail(other)).at(-1)).toMatch(/^Approved Alex Chen's request for Matter \d+ to view$/);
    // A wall is never opened to view.
    const walled = await matter(await client(), "walled");
    await ask(walled);
    expect(await hint(decide(await pending(walled), true, "viewer"))).toBe("access_walled");
  });
});

describe("merging two clients", () => {
  it("keeps the wider of somebody's two shares", async () => {
    const [gone, keep] = [await client(), await client()];
    const [worked, viewed] = [await matter(gone), await matter(gone)];
    await share(worked, "member", { until: "2031-01-31T23:59:59Z" });
    await shareClient(gone, "viewer");
    await as(dana, "select public.merge_records('client', $1, $2) as v", [keep, gone]);
    expect([(await standing(worked))[0]?.level, (await standing(viewed))[0]?.level]).toEqual(["member", "viewer"]);

    const [from, into] = [await client(), await client()];
    const m = await matter(from);
    await share(m, "viewer");
    await shareClient(from, "member");
    await as(dana, "select public.merge_records('client', $1, $2) as v", [into, from]);
    expect((await standing(m)).map((s) => s.level)).toEqual(["member"]);
  });
});
