import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { checkpointWorkflowJob, claimWorkflowJob, emitWorkflowEvent, SEED, setWorkflowConsumer, type SpectorDb } from "../src";
import { asUser, createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Whoever can open a matter can be invited to it, given its work and asked about it: the database's answer about somebody
 * else is the answer they'd get themselves, covers, shares and merged clients included.
 *
 * Dana owns the firm and leads the matters. Alex is an attorney on none of them.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;
const ALEX = "5eed0000-0000-4000-8000-0000000a1e00"; // attorney, on no matter's team
const MORGAN = "5eed0000-0000-4000-8000-00000000a6a0"; // admin
const KIT = "5eed0000-0000-4000-8000-0000000c1700"; // attorney, who left and came back five days ago
const OLU = "5eed0000-0000-4000-8000-00000000d1f0"; // another firm's owner
const EVERYONE = [dana, sam, priya, ALEX, MORGAN, KIT, OLU];

let pg: TestPg;
let db: SpectorDb;
let n = 0;
const uuid = () => crypto.randomUUID();
const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows[0]?.v as T);
const outcome = async (p: Promise<unknown>) => p.then(() => "ok", (e: Error & { code?: string }) => `${e.code} ${e.message}`);

const client = (name = `Marlowe Freight ${++n}`) =>
  one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id as v", [firm, name, dana]);
const matter = (c: string, access = "team") =>
  one<string>("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, $3, $4, $5, $5) returning id as v", [firm, c, `Matter ${++n}`, access, dana]);
const doc = (c: string, m: string | null, role = "editor") =>
  one<string>("insert into public.documents (workspace_id, client_id, matter_id, title, created_by, owner_id, general_role) values ($1, $2, $3, 'Advice', $4, $4, $5) returning id as v", [firm, c, m, dana, role]);

/** Days from now, so that a window can be in the past or still to come. */
async function cover(who: string, matters: string[], o: { actions?: string[]; from?: number; to?: number; ended?: boolean; at?: string } = {}) {
  const id = await one<string>(
    `insert into public.covers (workspace_id, principal_id, substitute_id, granted_by, actions, starts_at, expires_at, ended_at, ended_by)
     values ($1, $2, $3, $2, $4::text[], now() + make_interval(days => $5), coalesce($8::timestamptz, now() + make_interval(days => $6)),
             case when $7 then now() end, case when $7 then $2::uuid end) returning id as v`,
    [firm, dana, who, o.actions ?? ["tasks"], o.from ?? -1, o.to ?? 3, o.ended ?? false, o.at ?? null]);
  await pg.query("insert into public.cover_matters (cover_id, matter_id, workspace_id) select $1, m, $2 from unnest($3::uuid[]) m", [id, firm, matters]);
  return id;
}
const share = (who: string, at: { matter?: string; client?: string }, o: { made?: number; ends?: number; revoked?: boolean } = {}) =>
  one<string>(
    `insert into public.access_grants (workspace_id, grantee_id, matter_id, client_id, granted_by, created_at, ends_at, revoked_at, revoked_by)
     values ($1, $2, $3, $4, $5, now() + make_interval(days => $6), now() + make_interval(days => $7), case when $8 then now() end, case when $8 then $5::uuid end) returning id as v`,
    [firm, who, at.matter ?? null, at.client ?? null, dana, o.made ?? -2, o.ends ?? null, o.revoked ?? false]);
const endCover = (id: string) => pg.query("update public.covers set starts_at = starts_at - interval '30 days', expires_at = now() - interval '1 second' where id = $1", [id]);
const endShare = (id: string) => pg.query("update public.access_grants set ends_at = now() - interval '1 second' where id = $1", [id]);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  for (const [id, email] of [[ALEX, "alex"], [MORGAN, "morgan"], [KIT, "kit"], [OLU, "olu"]] as const) await createUser(pg, id, `${email}@example.com`);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'admin'), ($1, $4, 'attorney')", [firm, ALEX, MORGAN, KIT]);
  await pg.query("update public.workspace_members set created_at = now() - case when user_id = $2 then interval '5 days' else interval '1 year' end where workspace_id = $1", [firm, KIT]);
  await pg.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1)", [OLU]);
}, 120_000);

describe("what the database says about somebody else", () => {
  it("is what they can open themselves, over covers, shares and merged clients", async () => {
    // The same firm on every run.
    let seed = 20261225;
    const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)]!;
    const others = [sam, priya, ALEX, MORGAN, KIT];

    const clients: string[] = [];
    const matters: { id: string; client: string }[] = [];
    for (let i = 0; i < 26; i++) {
      const c = await client();
      clients.push(c);
      for (let k = Math.floor(random() * 4); k > 0; k--) matters.push({ id: await matter(c, pick(["open", "team", "team", "team", "walled"])), client: c });
    }
    for (const m of matters) {
      for (const who of others) {
        if (random() < 0.15) await pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4) on conflict do nothing", [m.id, firm, who, dana]);
      }
    }
    for (let i = 0; i < 24; i++) {
      const when = pick([{}, {}, {}, { from: 1, to: 4 }, { from: -9, to: -2 }, { ended: true }]);
      await cover(pick(others), [...new Set([pick(matters).id, pick(matters).id])], when);
    }
    for (let i = 0; i < 40; i++) {
      const at = random() < 0.4 ? { client: pick(clients) } : { matter: pick(matters).id };
      const how = pick([{}, {}, { ends: 2 }, { made: -20 }, { made: -20, ends: -1 }, { revoked: true }]);
      // One standing share of a thing for each person.
      await outcome(share(pick(others), at, how));
    }
    // Merges, some of them undone, and a second one on top.
    let merged = 0;
    const gone: string[] = [];
    for (let i = 0; i + 1 < clients.length; i += 2) {
      const r = await as<{ merged: boolean }>(dana, "select public.merge_records('client', $1, $2) as v", [clients[i], clients[i + 1]]);
      if (!r.merged) continue;
      merged++;
      gone.push(clients[i + 1]!);
      if (merged % 5 === 0) await as(dana, "select public.bulk_restore('client', $1::uuid[]) as v", [[clients[i + 1]]]);
    }
    await as(dana, "select public.merge_records('client', $1, $2) as v", [clients[2], clients[0]]);
    expect(merged).toBeGreaterThan(5);

    const docs: string[] = [];
    for (const m of matters) docs.push(await doc(await one<string>("select client_id as v from public.matters where id = $1", [m.id]), m.id));
    for (const c of clients) if (!gone.includes(c)) docs.push(await doc(c, null));

    const ms = matters.map((m) => m.id);
    const list = <T>(rows: { v: T }[]) => rows.map((r) => r.v).sort();
    const opened = new Map<string, string[]>(); // who: the matters they open
    let seen = 0;
    for (const who of EVERYONE) {
      const mine = await asUser(pg, who, async (tx) => ({
        matters: list((await tx.query<{ v: string }>("select x as v from unnest($1::uuid[]) x where private.can_read_matter(x)", [ms])).rows),
        clients: list((await tx.query<{ v: string }>("select x as v from unnest($1::uuid[]) x where private.can_read_client(x)", [clients])).rows),
        docs: list((await tx.query<{ v: string }>("select id as v from public.documents where id = any ($1::uuid[])", [docs])).rows),
        // On a matter, on a client, on neither.
        linked: list((await tx.query<{ v: string }>(
          `select concat_ws('/', coalesce(c::text, '-'), coalesce(m::text, '-')) as v
           from (select null::uuid as c, x as m from unnest($2::uuid[]) x union all select x, null from unnest($3::uuid[]) x union all select null, null) l
           where private.can_see_linked($1, c, m)`, [firm, ms, clients])).rows),
      }));
      const ask = async (sql: string, ids: string[]) => list((await pg.query<{ v: string }>(`select x as v from unnest($1::uuid[]) x where ${sql}`, [ids, who])).rows);
      expect(await ask("private.agreement_member_reads_matter($2, x)", ms)).toEqual(mine.matters);
      expect(await ask("private.discovery_member_reads(x, $2)", ms)).toEqual(mine.matters);
      expect(await ask("private.member_reads_client($2, x)", clients)).toEqual(mine.clients);
      expect(await ask("private.document_visible_to($2, x)", docs)).toEqual(mine.docs);
      expect(list((await pg.query<{ v: string }>(
        `select concat_ws('/', coalesce(c::text, '-'), coalesce(m::text, '-')) as v
         from (select null::uuid as c, x as m from unnest($3::uuid[]) x union all select x, null from unnest($4::uuid[]) x union all select null, null) l
         where private.linked_visible_to($1, $2, c, m)`, [who, firm, ms, clients])).rows)).toEqual(mine.linked);
      // An engagement without its matter yet goes by its client.
      const onboarding = "jsonb_populate_record(null::public.matter_onboardings, jsonb_build_object('workspace_id', $3::uuid, 'client_id', x))";
      expect(list((await pg.query<{ v: string }>(`select x as v from unnest($1::uuid[]) x where private.onboarding_member_reads($2, ${onboarding})`, [clients, who, firm])).rows)).toEqual(mine.clients);
      opened.set(who, mine.matters);
      seen += mine.matters.length;
    }
    // Everyone who opens a matter, and nobody else, is among those it can ask.
    for (const m of ms) {
      const readers = list((await pg.query<{ v: string }>("select user_id as v from private.matter_readers($1)", [m])).rows);
      expect(readers).toEqual(EVERYONE.filter((who) => opened.get(who)!.includes(m)).sort());
    }
    // The random firm has people in and out: neither everything nor nothing.
    expect(opened.get(OLU)).toEqual([]);
    expect(seen).toBeGreaterThan(ms.length);
    expect(opened.get(ALEX)!.length).toBeGreaterThan(3);
    expect(opened.get(ALEX)!.length).toBeLessThan(ms.length);
  }, 120_000);

  it("isn't for a member to ask, but through the database's own checks", async () => {
    const c = await client();
    expect(await outcome(as(ALEX, "select private.member_reads_client($1, $2) as v", [sam, c]))).toMatch(/^42501/);
  });
});

/** What Dana does with a matter's work, naming Alex: each is "ok" or the refusal. */
async function give(m: string, c: string) {
  const event = await as<string>(dana, `insert into public.events (workspace_id, kind, title, matter_id, starts_at, ends_at, time_zone)
    values ($1, 'meeting', 'Strategy call', $2, now() + interval '1 day', now() + interval '25 hours', 'America/New_York') returning id as v`, [firm, m]);
  const meeting = await as<string>(dana, `insert into public.meeting_sessions (workspace_id, client_id, matter_id, title, starts_at, ends_at, time_zone)
    values ($1, $2, $3, 'Kick-off', now() + interval '1 day', now() + interval '25 hours', 'America/New_York') returning id as v`, [firm, c, m]);
  const set = await as<string>(dana, `insert into public.discovery_sets (matter_id, direction, kind, title, other_party, served_on)
    values ($1, 'received', 'interrogatories', 'First interrogatories', 'Orbit Parts Inc', '2026-11-02') returning id as v`, [m]);
  const item = await as<string>(dana, "insert into public.discovery_items (set_id, number, body) values ($1, 1, 'Name every witness.') returning id as v", [set]);
  return {
    event: await outcome(as(dana, "insert into public.event_guests (event_id, workspace_id, user_id) values ($1, $2, $3) returning user_id as v", [event, firm, ALEX])),
    meeting: await outcome(as(dana, "insert into public.meeting_participants (session_id, workspace_id, user_id) values ($1, $2, $3) returning id as v", [meeting, firm, ALEX])),
    item: await outcome(as(dana, "update public.discovery_items set assigned_to = $2 where id = $1 returning id as v", [item, ALEX])),
  };
}
const REFUSED = { event: expect.stringMatching(/^23\d{3} /), meeting: expect.stringMatching(/^23514 /), item: expect.stringMatching(/^23514 /) };

describe.each([
  ["covering for a colleague", (m: string) => cover(ALEX, [m]), endCover],
  ["given a share", (m: string) => share(ALEX, { matter: m }), endShare],
] as const)("someone %s", (_, letIn, end) => {
  const job = (id: string) => one<string>("select status || coalesce(': ' || reason, '') as v from public.workflow_jobs where id = $1", [id]);
  beforeEach(async () => {
    await pg.query("delete from public.workflow_events");
    await setWorkflowConsumer(db, { name: "stub.access", version: 1, label: "Follow-up", topics: ["stub.access"], maxAttempts: 2 });
  });

  it("is invited to the matter's events and meetings and given its discovery, for as long as it lasts", async () => {
    const c = await client();
    const m = await matter(c);
    expect(await give(m, c)).toEqual(REFUSED);
    const access = await letIn(m);
    expect(await give(m, c)).toEqual({ event: "ok", meeting: "ok", item: "ok" });
    await end(access);
    expect(await give(m, c)).toEqual(REFUSED);
  });

  it("keeps the work that waits in their name, until they can't open the matter", async () => {
    const c = await client();
    const m = await matter(c);
    const access = await letIn(m);
    await emitWorkflowEvent(db, { firmId: firm, topic: "stub.access", subjectKind: "stub", subjectId: uuid(), clientId: c, matterId: m, state: "on", revision: "1", actorId: ALEX, cause: "test" });
    const first = (await claimWorkflowJob(db, "stub.access", 1, "w1"))!;
    expect(first.onBehalfOf).toBe(ALEX);
    await checkpointWorkflowJob(db, first.id, "w1", { step: "asked" }, { waitSeconds: 0 });
    expect((await claimWorkflowJob(db, "stub.access", 1, "w2"))!.id).toBe(first.id);
    await checkpointWorkflowJob(db, first.id, "w2", { step: "asked" }, { waitSeconds: 0 });
    await end(access);
    expect(await claimWorkflowJob(db, "stub.access", 1, "w3")).toBeNull();
    expect(await job(first.id)).toBe("cancelled: access_revoked");
  });

  it("does with a document what its sharing says, as the matter's team does", async () => {
    const c = await client();
    const m = await matter(c);
    const [read, comment, edit] = [await doc(c, m, "viewer"), await doc(c, m, "commenter"), await doc(c, m, "editor")];
    await letIn(m);
    const save = (d: string) => outcome(db.asMember(ALEX, async (q) => {
      const at = (await q.query<{ revision: number }>("select revision from public.documents where id = $1", [d])).rows[0]!.revision;
      await q.query("select public.document_save($1, $2, $3::jsonb, 'x')", [d, at, JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] })]);
    }));
    expect([await save(read), await save(comment), await save(edit)]).toEqual(["P0001 read_only", "P0001 read_only", "ok"]);
  });

  it("comes off a document's people after they can't open it any more, and can't be given a role on it", async () => {
    const c = await client();
    const m = await matter(c);
    const d = await doc(c, m, "viewer");
    const access = await letIn(m);
    const give = (role: string | null) => outcome(as(dana, "select public.document_share($1, $2, $3) as v", [d, ALEX, role]));
    const role = () => one<string>("select role as v from public.document_shares where document_id = $1 and user_id = $2", [d, ALEX]);
    expect([await give("editor"), await role()]).toEqual(["ok", "editor"]);
    await end(access);
    expect([await give("commenter"), await role()]).toEqual(["P0001 cant_open", "editor"]);
    expect([await give(null), await role()]).toEqual(["ok", undefined]);
  });

  it("is asked about a party that joins, when they're the firm's reviewer, along with whoever's asked without them", async () => {
    const [m, theirs] = [await matter(await client()), await matter(await client())];
    const asked = async (about: string) => (await pg.query<{ v: string }>("select private.asked_reviewers($1) as v", [about])).rows.map((r) => r.v).sort();
    await pg.query("update public.workspaces set conflicts_reviewer_id = $2 where id = $1", [firm, ALEX]);
    try {
      expect(await asked(m)).toEqual([dana, MORGAN].sort());
      const access = await letIn(m);
      expect(await asked(m)).toEqual([ALEX, dana, MORGAN].sort());
      await end(access);
      expect(await asked(m)).toEqual([dana, MORGAN].sort());
      // On a matter's team it's theirs, whatever else lets them in.
      await letIn(theirs);
      await pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4)", [theirs, firm, ALEX, dana]);
      expect(await asked(theirs)).toEqual([ALEX]);
    } finally {
      await pg.query("update public.workspaces set conflicts_reviewer_id = null where id = $1", [firm]);
    }
  });
});

describe("what someone covering may write", () => {
  const task = (m: string) => outcome(as(ALEX, "insert into public.tasks (workspace_id, title, matter_id) values ($1, 'Call the clerk', $2) returning id as v", [firm, m]));
  const note = (m: string) => outcome(as(ALEX, "insert into public.activities (workspace_id, kind, matter_id, body) values ($1, 'note', $2, 'Called the clerk') returning id as v", [firm, m]));
  const NO_TASKS = "42501 Your cover of this matter doesn't include working its tasks.";
  const NO_NOTES = "42501 Your cover of this matter doesn't include logging activity.";

  it("is what any of their covers of the matter says", async () => {
    const m = await matter(await client());
    await cover(ALEX, [m], { actions: ["activity"] });
    expect([await task(m), await note(m)]).toEqual([NO_TASKS, "ok"]);
    // A second one, that ends sooner or later, or at the same moment.
    const until = new Date(Date.now() + 3 * 86_400_000).toISOString();
    for (const at of [{ to: 1 }, { to: 30 }, { at: until }]) {
      const both = await matter(await client());
      await cover(ALEX, [both], { actions: ["activity"], at: until });
      await cover(ALEX, [both], { actions: ["tasks"], ...at });
      expect([await task(both), await note(both)]).toEqual(["ok", "ok"]);
    }
  });

  it("isn't what one that ended, or hasn't begun, would have let them", async () => {
    const m = await matter(await client());
    await cover(ALEX, [m], { actions: ["activity"] });
    await cover(ALEX, [m], { actions: ["tasks"], from: -9, to: -2 });
    await cover(ALEX, [m], { actions: ["tasks"], from: 1, to: 4 });
    await cover(ALEX, [m], { actions: ["tasks"], ended: true });
    expect([await task(m), await note(m)]).toEqual([NO_TASKS, "ok"]);
    const none = await matter(await client());
    await cover(ALEX, [none], { actions: [] });
    expect([await task(none), await note(none)]).toEqual([NO_TASKS, NO_NOTES]);
  });

  it("is everything when they were given a share of it too", async () => {
    const c = await client();
    const m = await matter(c);
    await cover(ALEX, [m], { actions: [] });
    const given = await share(ALEX, { client: c });
    expect([await task(m), await note(m)]).toEqual(["ok", "ok"]);
    await endShare(given);
    expect([await task(m), await note(m)]).toEqual([NO_TASKS, NO_NOTES]);
  });
});

describe("a consultation booked on a client its attorney can't open", () => {
  it("is on their calendar, and seen by whoever can open the client", async () => {
    const c = await client();
    await matter(c);
    // As public.book_consultation leaves it when the lead was merged into this client: on no client, and private.
    const event = (organizer: string, on: string | null = null) =>
      one<string>(
        `insert into public.events (workspace_id, kind, title, client_id, visibility, organizer_id, created_by, starts_at, ends_at, time_zone)
         values ($1, 'consultation', 'Consultation', $2, 'private', $3, $3, now() + interval '1 day', now() + interval '25 hours', 'UTC') returning id as v`, [firm, on, organizer]);
    const inquiry = (id: string) =>
      pg.query("insert into public.intake_inquiries (id, workspace_id, client_id, kind, name, summary, possible_conflict, matches_client, event_id) values (gen_random_uuid(), $1, $2, 'person', 'Wren Alder', 'They need help', false, false, $3)", [firm, c, id]);
    const seen = async (id: string) => {
      const who: string[] = [];
      for (const [name, person] of Object.entries({ dana, alex: ALEX, morgan: MORGAN, priya })) if (await as<boolean>(person, "select exists (select 1 from public.events where id = $1) as v", [id])) who.push(name);
      return who;
    };
    const booked = await event(ALEX);
    expect(await seen(booked)).toEqual(["alex"]);
    await inquiry(booked);
    // Dana leads the matter and Morgan is an admin; Priya can't open the client.
    expect(await seen(booked)).toEqual(["dana", "alex", "morgan"]);
    // One that was made private while it's on the client stays its organizer's.
    const own = await event(dana, c);
    await inquiry(own);
    expect(await seen(own)).toEqual(["dana"]);
  });
});
