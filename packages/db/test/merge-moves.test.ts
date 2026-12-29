import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createTestDbBefore, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Two records made one: everything on the merged record goes to the kept one, as the merge sheet says it does. The
 * lists below hold a row for every table with a key to clients or people, so a table added later fails here until a
 * merge moves it (private.move_client_rows, private.move_person_rows). What a matter is billed at, and who can open
 * what, stay as they were, and a merge never joins the two sides of a wall.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;

let pg: TestPg;
let db: SpectorDb;
let n = 0;
type Merged = { merged: boolean; reason?: string; moved?: Record<string, number> };
/** What the sheet is told: what it comes to with the first kept, then with the second. */
type Effect = { opens: "restricted" | "apart" | "walled" | "team" | null; shared: number; closes: { name: string; work: number }[]; portal: { sees: string[]; loses: string[] } };
type Effects = { kept: [Effect, Effect] };
const NOTHING: Effect = { opens: null, shared: 0, closes: [], portal: { sees: [], loses: [] } };
const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows[0]?.v as T);
const client = (name: string) => one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id as v", [firm, `${name} ${++n}`, dana]);
/** Whoever makes a matter leads its team, so nobody else opens a walled one until they're put on it. */
const matter = (c: string, access = "open", by: string = dana) => one<string>("insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, $3, $4, $5) returning id as v", [firm, c, `Matter ${++n}`, access, by]);
const person = (first: string, c: string | null = null) => one<string>("insert into public.people (workspace_id, client_id, first_name, last_name, created_by) values ($1, $2, $3, 'Ross', $4) returning id as v", [firm, c, first, dana]);
const party = (m: string, who: string) => pg.query("insert into public.matter_parties (workspace_id, matter_id, person_id, role) values ($1, $2, $3, 'witness')", [firm, m, who]);
const onTeam = (m: string, who: string) => pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4) on conflict do nothing", [m, firm, who, dana]);
const merge = (keep: string, gone: string, kind = "client", who: string = dana) => as<Merged>(who, "select public.merge_records($1, $2, $3) as v", [kind, keep, gone]);
const effects = (a: string, b: string, kind = "client", who: string = dana) => as<Effects | null>(who, "select public.merge_effects($1, $2, $3) as v", [kind, a, b]);
const opens = async (a: string, b: string, kind = "client") => (await effects(a, b, kind))!.kept.map((k) => k.opens);
const share = (who: string, at: { client?: string; matter?: string }, ends: string | null = null) =>
  one<string>("insert into public.access_grants (workspace_id, grantee_id, client_id, matter_id, granted_by, created_at, ends_at) values ($1, $2, $3, $4, $5, now() - interval '20 days', $6::timestamptz) returning id as v", [firm, who, at.client ?? null, at.matter ?? null, dana, ends]);
const restore = (kind: string, id: string) => as(dana, "select public.bulk_restore($1, $2::uuid[]) as v", [kind, [id]]);
const sees = async (who: string, table: string, id: string) => (await as<number>(who, `select count(*)::int as v from public.${table} where id = $1`, [id])) === 1;

/** Every table with a key to `to`, and the column that holds it. */
const pointing = async (to: "clients" | "people") =>
  (await pg.query<{ t: string; c: string }>(
    `select distinct c.conrelid::regclass::text as t, a.attname::text as c from pg_constraint c
     join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey) and a.attname <> 'workspace_id'
     where c.contype = 'f' and c.confrelid = ('public.' || $1)::regclass order by 1, 2`, [to])).rows;
const on = (t: string, col: string, id: string) => one<number>(`select count(*)::int as v from public.${t} where ${col} = $1`, [id]);

/** One row of each kind on a client, `m` one of its matters: what a merge has to move. */
const PLANT: Record<string, (c: string, m: string) => Promise<unknown>> = {
  access_grants: (c) => pg.query("insert into public.access_grants (workspace_id, grantee_id, client_id, granted_by) values ($1, $2, $3, $4)", [firm, sam, c, dana]),
  activities: (c) => as(dana, "insert into public.activities (workspace_id, kind, client_id, body) values ($1, 'note', $2, 'They called back') returning id as v", [firm, c]),
  agreements: (c) => as(dana, "insert into public.agreements (workspace_id, client_id, title, created_by, owner_id) values ($1, $2, 'Engagement', $3, $3) returning id as v", [firm, c, dana]),
  billing_rates: (c) => pg.query("insert into public.billing_rates (workspace_id, timekeeper_id, client_id, rate_cents, effective_from, created_by) values ($1, $2, $3, 35000, '2026-01-01', $2)", [firm, dana, c]),
  case_theory_versions: (c, m) => pg.query("insert into public.case_theory_versions (workspace_id, client_id, matter_id, version, reason) values ($1, $2, $3, 1, 'First')", [firm, c, m]),
  client_promises: (c) => as(dana, "insert into public.client_promises (workspace_id, client_id, words, due_on) values ($1, $2, 'We will call on Friday', current_date + 3) returning id as v", [firm, c]),
  client_updates: (c) => as(dana, "insert into public.client_updates (workspace_id, client_id, channel, body, status) values ($1, $2, 'email', 'The hearing is set', 'sent') returning id as v", [firm, c]),
  conversations: (c) => as(dana, "insert into public.conversations (workspace_id, client_id, title) values ($1, $2, 'About them') returning id as v", [firm, c]),
  documents: (c) => as(dana, "insert into public.documents (workspace_id, client_id, title, created_by) values ($1, $2, 'Letter', $3) returning id as v", [firm, c, dana]),
  events: (c) => as(dana, "insert into public.events (workspace_id, kind, title, client_id, organizer_id, starts_at, ends_at, time_zone, created_by) values ($1, 'meeting', 'Kick-off', $2, $3, now(), now() + interval '1 hour', 'America/New_York', $3) returning id as v", [firm, c, dana]),
  expenses: (c, m) => pg.query("insert into public.expenses (workspace_id, client_id, matter_id, spent_by, incurred_on, description, unit_cents, created_by) values ($1, $2, $3, $4, '2026-12-01', 'Filing fee', 40000, $4)", [firm, c, m, dana]),
  intake_assumptions: (c, m) => pg.query("insert into public.intake_assumptions (workspace_id, client_id, matter_id, question, state) values ($1, $2, $3, 'Is there a lease?', 'unknown')", [firm, c, m]),
  intake_inquiries: (c) => pg.query("insert into public.intake_inquiries (id, workspace_id, client_id, kind, name, summary, possible_conflict, matches_client) values (gen_random_uuid(), $1, $2, 'organization', 'Them', 'They need help', true, true)", [firm, c]),
  intake_links: (c) => pg.query("insert into public.intake_links (workspace_id, client_id, token_hash, sent_by) values ($1, $2, gen_random_uuid()::text, $3)", [firm, c, dana]),
  intake_reviews: (c, m) => pg.query("insert into public.intake_reviews (workspace_id, client_id, matter_id, milestone, snapshot) values ($1, $2, $3, 'engagement', '[]')", [firm, c, m]),
  integration_links: (c) => pg.query("insert into public.integration_links (workspace_id, client_id, tool, account, host, kind, outside_id, made, created_by) values ($1, $2, 'hubspot', '1', 'app.hubspot.com', 'company', $3, true, $4)", [firm, c, `c${++n}`, dana]),
  invoices: (c, m) => pg.query("insert into public.invoices (workspace_id, client_id, matter_id, created_by) values ($1, $2, $3, $4)", [firm, c, m, dana]),
  mail_threads: async (c) => {
    const box = await one<string>("insert into public.mailboxes (workspace_id, owner_id, address) values ($1, $2, $3) returning id as v", [firm, dana, `dana${++n}@example.com`]);
    return pg.query("insert into public.mail_threads (workspace_id, mailbox_id, client_id, subject, last_message_at) values ($1, $2, $3, 'Re: lease', now())", [firm, box, c]);
  },
  matter_parties: async (c, m) => pg.query("insert into public.matter_parties (workspace_id, matter_id, client_id, role) values ($1, $2, $3, 'related_party')", [firm, m, c]),
  matters: (c) => matter(c),
  meeting_sessions: (c) => as(dana, "insert into public.meeting_sessions (workspace_id, client_id, title, organizer_id, starts_at, ends_at, time_zone, created_by) values ($1, $2, 'Call', $3, now(), now() + interval '1 hour', 'America/New_York', $3) returning id as v", [firm, c, dana]),
  name_aliases: (c) => as(dana, "insert into public.name_aliases (workspace_id, client_id, alias, created_by) values ($1, $2, $3, $4) returning id as v", [firm, c, `Trading name ${++n}`, dana]),
  people: (c) => as(dana, "insert into public.people (workspace_id, client_id, first_name, last_name, created_by) values ($1, $2, 'Kay', 'Ross', $3) returning id as v", [firm, c, dana]),
  portal_access: (c) => pg.query("insert into public.portal_access (workspace_id, client_id, email, name, granted_by) values ($1, $2, $3, 'Kay Ross', $4)", [firm, c, `kay${++n}@example.com`, dana]),
  profile_requests: (c) => pg.query("insert into public.profile_requests (to_user, kind, from_name, from_email, message, client_id, to_workspace) values ($1, 'consultation', 'Kay', 'kay@example.com', 'Could we talk?', $2, $3)", [dana, c, firm]),
  release_requests: async (c, m) => {
    const d = await as<string>(dana, "insert into public.documents (workspace_id, client_id, matter_id, title, created_by) values ($1, $2, $3, 'Advice', $4) returning id as v", [firm, c, m, dana]);
    return pg.query("insert into public.release_requests (workspace_id, client_id, matter_id, kind, title, purpose, document_id) values ($1, $2, $3, 'advice', 'Advice', 'To send', $4)", [firm, c, m, d]);
  },
  tasks: (c) => as(dana, "insert into public.tasks (workspace_id, client_id, title, created_by) values ($1, $2, 'Call them', $3) returning id as v", [firm, c, dana]),
  time_entries: (c, m) => pg.query("insert into public.time_entries (workspace_id, client_id, matter_id, timekeeper_id, work_date, minutes, created_by) values ($1, $2, $3, $4, '2026-12-01', 30, $4)", [firm, c, m, dana]),
  workflow_events: (c) => pg.query("insert into public.workflow_events (workspace_id, topic, subject_kind, subject_id, client_id, cause, dedupe_key) values ($1, 'test.topic', 'client', $2, $2, 'test', $3)", [firm, c, `k${++n}`]).catch(() => pg.query("insert into public.workflow_events (id, workspace_id, topic, subject_kind, subject_id, client_id, cause, dedupe_key) overriding system value values ($4, $1, 'test.topic', 'client', $2, $2, 'test', $3)", [firm, c, `k${++n}`, 900000 + n])),
  workflow_jobs: async (c) => {
    const e = await one<string>("select max(id)::text as v from public.workflow_events", []);
    const kind = `probe.${++n}`;
    await pg.query("insert into public.workflow_consumers (name, version, topics, label) values ($1, 1, '{test.topic}', 'A job')", [kind]);
    return pg.query("insert into public.workflow_jobs (workspace_id, event_id, consumer, consumer_version, topic, label, client_id) values ($1, $2, $4, 1, 'test.topic', 'A job', $3)", [firm, e, c, kind]);
  },
  workflow_runs: (c) => pg.query("insert into public.workflow_runs (workspace_id, client_id, title, created_by) values ($1, $2, 'A run', $3)", [firm, c, dana]),
  workflow_proposals: async (c) => {
    const r = await one<string>("insert into public.workflow_runs (workspace_id, client_id, title, created_by) values ($1, $2, 'A run', $3) returning id as v", [firm, c, dana]);
    return pg.query("insert into public.workflow_proposals (workspace_id, run_id, position, kind, client_id, created_by) values ($1, $2, 0, 'note.create', $3, $4)", [firm, r, c, dana]);
  },
};
/** Tables a merge leaves to their own module's trigger, and why nothing is planted for them here. */
const ELSEWHERE: Record<string, string> = {
  channels: "Messages moves a client's channel itself, as the merged client is deleted (its Slice 4)",
  matter_onboardings: "an engagement's checklist follows its agreement (engagement-onboarding.test.ts)",
};


/** One row of each kind on a person: what a merge of two people has to move. */
const PLANT_ON_PERSON: Record<string, (p: string, c: string, m: string) => Promise<unknown>> = {
  "activities.person_id": (p) => as(dana, "insert into public.activities (workspace_id, kind, person_id, body) values ($1, 'note', $2, 'Prefers mornings') returning id as v", [firm, p]),
  "agreement_recipients.person_id": async (p, c) => {
    const a = await as<string>(dana, "insert into public.agreements (workspace_id, client_id, title, created_by, owner_id) values ($1, $2, 'Engagement', $3, $3) returning id as v", [firm, c, dana]);
    return pg.query("insert into public.agreement_recipients (workspace_id, agreement_id, person_id, name, email, role) values ($1, $2, $3, 'Kay Ross', 'kay@example.com', 'signer')", [firm, a, p]);
  },
  "client_promises.audience_id": (p, c) => as(dana, "insert into public.client_promises (workspace_id, client_id, words, due_on, audience_id) values ($1, $2, 'We will call Kay', current_date + 3, $3) returning id as v", [firm, c, p]),
  "integration_links.person_id": (p) => pg.query("insert into public.integration_links (workspace_id, person_id, tool, account, host, kind, outside_id, made, created_by) values ($1, $2, 'hubspot', '1', 'app.hubspot.com', 'contact', $3, true, $4)", [firm, p, `p${++n}`, dana]),
  "matter_parties.person_id": (p, _c, m) => party(m, p),
  "name_aliases.person_id": (p) => as(dana, "insert into public.name_aliases (workspace_id, person_id, alias, created_by) values ($1, $2, $3, $4) returning id as v", [firm, p, `Known as ${++n}`, dana]),
  "tasks.person_id": (p) => as(dana, "insert into public.tasks (workspace_id, person_id, title, created_by) values ($1, $2, 'Call Kay', $3) returning id as v", [firm, p, dana]),
};

/** Everyone joined a year ago, so a share made since is a live one. */
const joined = () => pg.query("update public.workspace_members set created_at = now() - interval '1 year'");

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  await joined();
  db = testSpectorDb(pg);
}, 180_000);

describe("what a client merge moves", () => {
  it("is every kind of row there is on a client", async () => {
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    await matter(keep);
    const theirs = await matter(gone);
    expect([...Object.keys(PLANT), ...Object.keys(ELSEWHERE)].sort()).toEqual((await pointing("clients")).map((r) => r.t));
    for (const [t, plant] of Object.entries(PLANT)) {
      await plant(gone, theirs).catch((e: Error) => {
        throw new Error(`${t}: ${e.message}`);
      });
      expect(await on(t, "client_id", gone), t).toBeGreaterThan(0);
    }
    // Nobody hears of a merge. The client's share takes its own notice along: Sam can open these matters without it.
    const heard = () => one("select jsonb_object_agg(kind, n) as v from (select kind, count(*)::int as n from public.notifications group by kind) x");
    const told = await heard();
    expect(told).toMatchObject({ share: 1 });
    expect(await merge(keep, gone)).toMatchObject({ merged: true, moved: { matters: 2, events: 1, meetings: 1 } });
    const left: Record<string, number> = {};
    for (const t of Object.keys(PLANT)) if (await on(t, "client_id", gone)) left[t] = await on(t, "client_id", gone);
    expect(left).toEqual({});
    // A share goes to the matters it showed (below); the rest is on the kept client.
    for (const t of Object.keys(PLANT)) expect(await on(t, "client_id", keep), t).toBeGreaterThan(0);
    const { share: _, ...rest } = told as Record<string, number>;
    expect(await heard()).toEqual(rest);
  });

  it("counts events and meetings with what moved, and says nothing of email, invoices or time", async () => {
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    const m = await matter(gone);
    await PLANT.events!(gone, m);
    for (const t of ["invoices", "time_entries", "mail_threads"]) await PLANT[t]!(gone, m);
    const done = await merge(keep, gone);
    expect(done.moved).toEqual({ matters: 1, people: 0, parties: 0, activities: 0, tasks: 0, documents: 0, events: 1, meetings: 0 });
    expect(await one("select moved as v from public.record_merges where merged_id = $1", [gone])).toEqual(done.moved);
  });

  it("is counted only as far as everyone who can open the client can open it", async () => {
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    const [open, shut] = [await matter(gone), await matter(gone, "walled")];
    await onTeam(shut, dana);
    const [known, hidden] = [await person("Kay", gone), await person("Quinn")];
    await party(shut, hidden);
    const note = (m: string | null, who: string | null = null) => pg.query("insert into public.activities (workspace_id, kind, client_id, matter_id, person_id, body, created_by) values ($1, 'note', $2, $3, $4, 'Said so', $5)", [firm, gone, m, who, dana]);
    const event = (m: string | null, visibility = "default") =>
      pg.query("insert into public.events (workspace_id, kind, title, client_id, matter_id, visibility, organizer_id, starts_at, ends_at, time_zone, created_by) values ($1, 'meeting', 'Call', $2, $3, $4, $5, now(), now() + interval '1 hour', 'UTC', $5)", [firm, gone, m, visibility, dana]);
    for (const m of [null, open, shut]) {
      await note(m);
      await event(m);
      await pg.query("insert into public.tasks (workspace_id, client_id, matter_id, title, created_by, assignee_id) values ($1, $2, $3, 'Call them', $4, $4)", [firm, gone, m, dana]);
    }
    // One about their own contact, one about someone who's only on the walled matter, and an hour of Dana's own.
    await note(null, known);
    await note(null, hidden);
    await event(null, "private");
    const done = await merge(keep, gone);
    expect(done.moved).toEqual({ matters: 1, people: 1, parties: 0, activities: 3, tasks: 2, documents: 0, events: 2, meetings: 0 });
    // Sam isn't on the walled matter: what the history and the audit log say moved is what Sam can open.
    const reads = async (t: string) => as<number>(sam, `select count(*)::int as v from public.${t} where client_id = $1`, [keep]);
    expect({ matters: await reads("matters"), activities: await reads("activities"), tasks: await reads("tasks"), events: await reads("events") }).toEqual({ matters: 1, activities: 3, tasks: 2, events: 2 });
    expect(await as(sam, "select moved as v from public.record_merges where merged_id = $1", [gone])).toEqual(done.moved);
    expect(await as(sam, "select detail -> 'moved' as v from public.audit_events where action = 'client.merged' and target_id = $1", [keep])).toEqual(done.moved);
    // A person's the same way: of a party to two matters, the one the firm can open.
    const [kay, kaye] = [await person("Kay"), await person("Kaye")];
    for (const m of [open, shut]) await party(m, kaye);
    expect((await merge(kay, kaye, "person")).moved).toEqual({ parties: 1, activities: 0, tasks: 0 });
  });

  it("is a finalized invoice too, as it was issued", async () => {
    const seeded = await one<{ id: string; client_id: string } & Record<string, unknown>>("select to_jsonb(i) as v from public.invoices i where i.status = 'paid' and i.client_id = $1 limit 1", [SEED.clients.bellhaven]);
    await expect(pg.query("update public.invoices set client_id = $2 where id = $1", [seeded.id, await client("Elsewhere")])).rejects.toThrow(/finalized invoice does not change/);
    const keep = await client("Bellhaven Group");
    expect((await merge(keep, SEED.clients.bellhaven)).merged).toBe(true);
    expect(await one("select to_jsonb(i) as v from public.invoices i where i.id = $1", [seeded.id])).toEqual({ ...seeded, client_id: keep });
  });

  it("is moved by a merge alone", async () => {
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    await expect(as(dana, "select private.move_client_rows($1, $2, '{}', $3) as v", [gone, keep, dana])).rejects.toThrow(/only as it's merged/);
    await expect(as(dana, "select private.move_person_rows($1, $2) as v", [gone, keep])).rejects.toThrow(/only as they're merged/);
    await expect(as(dana, "select private.keep_merged_name('client', $1, $2, 'Other', $3) as v", [gone, keep, dana])).rejects.toThrow(/only as its record is merged/);
    await expect(as(dana, "select private.merge_opens('client', $1, $2) as v", [gone, keep])).rejects.toThrow(/only the database asks/);
    await expect(as(dana, "select private.deciding_matters('client', $1) as v", [gone])).rejects.toThrow(/only the database asks/);
    await expect(as(dana, "select private.merge_effect('client', $1, $2) as v", [gone, keep])).rejects.toThrow(/only the database asks/);
    await expect(as(dana, "select private.merge_work('client', $1::uuid[], $2) as v", [[gone], sam])).rejects.toThrow(/only the database asks/);
  });

  it("is a task from a meeting held on the client itself", async () => {
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    const met = await PLANT.meeting_sessions!(gone, "");
    await as(dana, "insert into public.tasks (workspace_id, client_id, title, created_by, meeting_id, from_text) values ($1, $2, 'Send the lease', $3, $4, 'Dana will send the lease') returning id as v", [firm, gone, dana, met]);
    expect(await merge(keep, gone)).toMatchObject({ merged: true, moved: { tasks: 1, meetings: 1 } });
  });

  it("is a promise to someone who has left the client since, still made to them", async () => {
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    const kay = await person("Kay", gone);
    const promised = await PLANT_ON_PERSON["client_promises.audience_id"]!(kay, gone, "");
    await pg.query("update public.people set client_id = null where id = $1", [kay]);
    expect((await merge(keep, gone)).merged).toBe(true);
    expect(await one("select jsonb_build_array(client_id, audience_id) as v from public.client_promises where id = $1", [promised])).toEqual([keep, kay]);
    // Who it's to is still checked as they're chosen.
    await expect(as(dana, "update public.client_promises set audience_id = $2 where id = $1 returning id as v", [promised, await person("Lee")])).rejects.toThrow(/isn't at this client/);
    // And it can be marked kept.
    expect(await as(dana, "update public.client_promises set status = 'kept' where id = $1 returning status as v", [promised])).toBe("kept");
  });
});

describe("what a merge of two people moves", () => {
  it("is every kind of row there is on a person", async () => {
    const c = await client("Employer");
    const m = await matter(c);
    const [keep, gone] = [await person("Kay", c), await person("Kaye", c)];
    expect(Object.keys(PLANT_ON_PERSON).sort()).toEqual((await pointing("people")).map((r) => `${r.t}.${r.c}`));
    for (const [at, plant] of Object.entries(PLANT_ON_PERSON)) {
      await plant(gone, c, m).catch((e: Error) => {
        throw new Error(`${at}: ${e.message}`);
      });
    }
    expect((await merge(keep, gone, "person")).merged).toBe(true);
    for (const at of Object.keys(PLANT_ON_PERSON)) {
      const [t, col] = at.split(".") as [string, string];
      expect([at, await on(t, col, gone), (await on(t, col, keep)) > 0]).toEqual([at, 0, true]);
    }
  });
});

describe("the names a merge leaves behind", () => {
  const known = async (id: string) => (await pg.query<{ v: string }>("select alias as v from public.name_aliases where client_id = $1 or person_id = $1 order by alias collate \"C\"", [id])).rows.map((r) => r.v);
  const named = (name: string) => one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id as v", [firm, name, dana]);

  it("are the kept client's other names, each once", async () => {
    const [keep, gone] = [await named("Harlow Freight LLC"), await named("Harlow Trucking")];
    for (const [c, alias] of [[keep, "Harlow Road"], [gone, "harlow road"], [gone, "HT"]] as const) await as(dana, "insert into public.name_aliases (workspace_id, client_id, alias, created_by) values ($1, $2, $3, $4) returning id as v", [firm, c, alias, dana]);
    await merge(keep, gone);
    expect(await known(keep)).toEqual(["HT", "Harlow Road", "Harlow Trucking"]);
    expect(await known(gone)).toEqual([]);
  });

  it("leave out the mark a web inquiry's lead gets, and the name the client goes by already", async () => {
    const [keep, lead, second] = [await named("Orrin Vale"), await named("Orrin Vale (web inquiry)"), await named("Orrin J. Vale (web inquiry 2)")];
    await merge(keep, lead);
    expect(await known(keep)).toEqual([]);
    await merge(keep, second);
    expect(await known(keep)).toEqual(["Orrin J. Vale"]);
  });

  it("are whichever name a person doesn't go by now", async () => {
    const [keep, gone] = [await person("Bob"), await person("Robert")];
    expect(await as<Merged>(dana, "select public.merge_records('person', $1, $2, '{first_name,last_name}') as v", [keep, gone])).toMatchObject({ merged: true });
    expect(await known(keep)).toEqual(["Bob Ross"]);
  });
});

describe("a page left open on a record that was merged", () => {
  it("saves to the record it went into", async () => {
    const [keep, gone, last] = [await client("Kept"), await client("Gone"), await client("Last")];
    const theirs = await matter(gone);
    await merge(keep, gone);
    await merge(last, keep);
    const saved = ["activities", "tasks", "client_updates", "client_promises", "people", "matters", "events", "documents", "meeting_sessions", "matter_parties"];
    for (const t of saved) {
      const before = await on(t, "client_id", last);
      await PLANT[t]!(gone, theirs);
      expect([t, await on(t, "client_id", gone), (await on(t, "client_id", last)) - before]).toEqual([t, 0, 1]);
    }
    // On one of its matters, which is the kept client's now.
    expect(await as(dana, "insert into public.meeting_sessions (workspace_id, client_id, matter_id, title, organizer_id, starts_at, ends_at, time_zone, created_by) values ($1, $2, $3, 'Call', $4, now(), now() + interval '1 hour', 'UTC', $4) returning client_id as v", [firm, gone, theirs, dana])).toBe(last);
    // A client that was only deleted keeps what's saved on it, and so does one that was merged and restored.
    const plain = await client("Plain");
    await pg.query("update public.clients set deleted_at = now() where id = $1", [plain]);
    await restore("client", gone);
    for (const c of [plain, gone]) {
      await pg.query("insert into public.tasks (workspace_id, client_id, title, created_by, assignee_id) values ($1, $2, 'Call them', $3, $3)", [firm, c, dana]);
      expect(await on("tasks", "client_id", c)).toBe(1);
    }
  });

  it("saves to the person they went into", async () => {
    const m = await matter(await client("Employer"));
    const [keep, gone] = [await person("Kay"), await person("Kaye")];
    await merge(keep, gone, "person");
    for (const at of ["activities.person_id", "tasks.person_id", "matter_parties.person_id"]) {
      await PLANT_ON_PERSON[at]!(gone, "", m);
      const [t, col] = at.split(".") as [string, string];
      expect([at, await on(t, col, gone), await on(t, col, keep)]).toEqual([at, 0, 1]);
    }
  });

  it("is refused where the person saving can't open that one", async () => {
    const [team, lead] = [await client("Team"), await client("Lead")];
    await onTeam(await matter(team, "team"), dana);
    await merge(team, lead);
    const note = (who: string) => as<string>(who, "insert into public.activities (workspace_id, kind, client_id, body, created_by) values ($1, 'note', $2, 'They called back', $3) returning client_id as v", [firm, lead, who]);
    await expect(note(sam)).rejects.toThrow(/row-level security/);
    expect(await note(dana)).toBe(team);
  });
});

describe("rates and shares", () => {
  const rate = (who: string, at: { client?: string; matter?: string }, cents: number, from: string) =>
    pg.query("insert into public.billing_rates (workspace_id, timekeeper_id, client_id, matter_id, rate_cents, effective_from, created_by) values ($1, $2, $3, $4, $5, $6, $7)", [firm, who, at.client ?? null, at.matter ?? null, cents, from, dana]);
  const billed = (who: string, m: string, day: string) => one<string>("select private.rate_for($1, $2, $3, $4)::text as v", [firm, who, m, day]);
  const shares = async (id: string) => (await pg.query<{ grantee_id: string; matter_id: string | null; client_id: string | null }>("select grantee_id, matter_id, client_id from public.access_grants where revoked_at is null and (client_id = $1 or matter_id in (select m.id from public.matters m where m.client_id = $1)) order by grantee_id, matter_id nulls first", [id])).rows;

  it("bills each matter what it was billed at, where both clients have a rate for someone", async () => {
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    const [ours, theirs, own] = [await matter(keep), await matter(gone), await matter(gone)];
    await rate(dana, { client: keep }, 40000, "2026-01-01");
    await rate(dana, { client: gone }, 30000, "2026-01-01");
    await rate(dana, { client: gone }, 32000, "2026-06-01");
    await rate(dana, { matter: own }, 25000, "2026-03-01");
    const days = ["2026-02-01", "2026-04-01", "2026-07-01"];
    const all = async () => Promise.all([ours, theirs, own].flatMap((m) => days.map((d) => billed(dana, m, d))));
    const before = await all();
    expect(before).toEqual(["40000", "40000", "40000", "30000", "30000", "32000", "30000", "25000", "25000"]);
    await merge(keep, gone);
    expect(await all()).toEqual(before);
    expect(await billed(dana, await matter(keep), "2026-07-01")).toBe("40000");
  });

  it("bills a matter that moves at the firm's rate until the merged client's own begins", async () => {
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    const theirs = await matter(gone);
    await rate(sam, {}, 47500, "2024-01-01");
    await rate(sam, { client: keep }, 50000, "2024-01-01");
    await rate(sam, { client: gone }, 35000, "2027-01-01");
    const days = ["2024-06-01", "2026-12-25", "2027-02-01"];
    const before = await Promise.all(days.map((d) => billed(sam, theirs, d)));
    expect(before[2]).toBe("35000");
    expect(new Set(before.slice(0, 2)).has("50000")).toBe(false);
    await merge(keep, gone);
    expect(await Promise.all(days.map((d) => billed(sam, theirs, d)))).toEqual(before);
  });

  it("makes a rate only one of them has the client's", async () => {
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    const ours = await matter(keep);
    await rate(sam, { client: gone }, 21000, "2026-01-01");
    await merge(keep, gone);
    expect(await billed(sam, ours, "2026-07-01")).toBe("21000");
  });

  it("shows a rate to nobody who can't open what it's for", async () => {
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    const [ours, theirs] = [await matter(keep, "walled"), await matter(gone, "walled")];
    for (const m of [ours, theirs]) await onTeam(m, dana);
    await rate(priya, { client: keep }, 20000, "2026-01-01");
    await rate(priya, { client: gone }, 15000, "2026-01-01");
    expect((await merge(keep, gone)).merged).toBe(true);
    // Sam sees the firm's bills, and Priya is whose rates they are.
    for (const [at, id] of [["matter_id", theirs], ["client_id", keep]] as const) {
      const reads = (who: string) => as<boolean>(who, `select count(*) > 0 as v from public.billing_rates where ${at} = $1`, [id]);
      expect([at, await reads(dana), await reads(sam), await reads(priya)]).toEqual([at, true, false, false]);
    }
    await onTeam(theirs, sam);
    expect(await as(sam, "select rate_cents::int as v from public.billing_rates where matter_id = $1", [theirs])).toBe(15000);
  });

  it("leaves someone the merged client was shared with its matters, and none of the kept client's", async () => {
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    const [ours, theirs, walled] = [await matter(keep, "team"), await matter(gone, "team"), await matter(gone, "walled")];
    await pg.query("insert into public.access_grants (workspace_id, grantee_id, client_id, granted_by) values ($1, $2, $3, $4)", [firm, sam, gone, dana]);
    for (const m of [ours, theirs, walled]) await onTeam(m, dana);
    // The wall is Dana's alone on both sides of the pair, so take it off: this test is about shares.
    await pg.query("delete from public.matters where id = $1", [walled]);
    expect([await sees(sam, "matters", ours), await sees(sam, "matters", theirs)]).toEqual([false, true]);
    expect(await merge(keep, gone)).toMatchObject({ merged: true });
    expect([await sees(sam, "matters", ours), await sees(sam, "matters", theirs)]).toEqual([false, true]);
    expect(await shares(keep)).toEqual([{ grantee_id: sam, matter_id: theirs, client_id: null }]);
    expect(await as<string>(dana, "select string_agg(e.summary, '; ') as v from public.audit_events e where e.action = 'access.shared' and e.matter_id = $1", [theirs])).toMatch(/^Kept a matter shared with Sam Reyes as its client was merged$/);
  });

  it.each([["ended already", "now() - interval '10 days'"], ["ends tomorrow", "now() + interval '1 day'"]])("keeps a matter open to someone whose own share of it %s", async (_what, ends) => {
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    const theirs = await matter(gone, "team");
    await onTeam(theirs, dana);
    await share(priya, { matter: theirs }, await one<string>(`select (${ends})::text as v`));
    await share(priya, { client: gone });
    expect(await sees(priya, "matters", theirs)).toBe(true);
    await merge(keep, gone);
    expect(await sees(priya, "matters", theirs)).toBe(true);
    expect(await one("select jsonb_agg(ends_at) as v from public.access_grants where matter_id = $1 and grantee_id = $2 and revoked_at is null", [theirs, priya])).toEqual([null]);
  });

  it("says how many people a client is shared with would open more", async () => {
    const [a, b] = [await client("A"), await client("B")];
    for (const c of [a, b]) await onTeam(await matter(c, "team"), dana);
    const said = async (x: string, y: string) => (await effects(x, y))!.kept.map((k) => [k.opens, k.shared]);
    expect(await said(a, b)).toEqual([[null, 0], [null, 0]]);
    await share(sam, { client: a });
    // Kept, the client shared with Sam brings Sam the other's matter. Merged away, only its own matters stay shared.
    expect(await said(a, b)).toEqual([["team", 1], ["team", 0]]);
    expect(await said(b, a)).toEqual([["team", 0], ["team", 1]]);
  });
});

describe("inquiries", () => {
  const inquiry = (c: string, name: string) => one<string>("insert into public.intake_inquiries (id, workspace_id, client_id, kind, name, summary, possible_conflict, matches_client) values (gen_random_uuid(), $1, $2, 'person', $3, 'They need help', true, true) returning id as v", [firm, c, name]);
  const named = (name: string) => one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'person', $2, 'lead', $3) returning id as v", [firm, name, dana]);

  it("are all kept when two leads become one, and the merged lead isn't a match for its own inquiry", async () => {
    const [first, second] = [await named("Tamsin Oduya"), await named("Tamsin Oduya (web inquiry)")];
    const [one1, two] = [await inquiry(first, "Tamsin Oduya"), await inquiry(second, "Tamsin Oduya")];
    expect((await merge(first, second)).merged).toBe(true);
    expect((await pg.query("select id, matches_client from public.intake_inquiries where client_id = $1 order by created_at", [first])).rows).toEqual(expect.arrayContaining([{ id: one1, matches_client: false }, { id: two, matches_client: false }]));
    expect(await as(dana, "select count(*)::int as v from public.intake_conflicts($1)", [two])).toBe(0);
    expect(await as(dana, "select public.intake_hidden_hits($1) as v", [two])).toBe(0);
    // Restored, it's a client of its own again, and so a match.
    await restore("client", second);
    expect(await as(dana, "select array_agg(name) as v from public.intake_conflicts($1)", [two])).toEqual(["Tamsin Oduya (web inquiry)"]);
  });

  it("still find their own client on the other side of someone else's matter", async () => {
    const [zed, lead] = [await named("Zed Corp"), await named("Zed Corp (web inquiry)")];
    const theirs = await matter(await client("Ada Estate"));
    await pg.query("insert into public.matter_parties (workspace_id, matter_id, client_id, role) values ($1, $2, $3, 'adverse_party')", [firm, theirs, zed]);
    await pg.query("insert into public.matter_parties (workspace_id, matter_id, client_id, role) values ($1, $2, $3, 'related_party')", [firm, await matter(zed), zed]);
    const asked = await inquiry(lead, "Zed Corp");
    await merge(zed, lead);
    expect(await as(dana, "select jsonb_agg(jsonb_build_array(role, matter_id)) as v from public.intake_conflicts($1)", [asked])).toEqual([["adverse_party", theirs]]);
  });

  it("book a consultation the attorney who takes it can see, whichever client the lead went into", async () => {
    const at = (days: number, hhmm: string) => new Date(`${new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)}T${hhmm}:00.000Z`).toISOString();
    await pg.query("insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by) values ($1, 'published', '#2457f5', 'inter', 'marrow-lisle', 'Marrow & Lisle LLP', $2) on conflict (workspace_id, stage) do update set portal_address = excluded.portal_address", [firm, dana]);
    await pg.query("insert into public.calendar_settings (workspace_id, user_id, time_zone, work_days, work_start, work_end) values ($1, $2, 'UTC', '{0,1,2,3,4,5,6}', '09:00', '17:00') on conflict (workspace_id, user_id) do update set time_zone = 'UTC', work_days = excluded.work_days, work_start = '09:00', work_end = '17:00'", [firm, sam]);
    await pg.query("insert into public.intake_settings (workspace_id, consult_with, consult_minutes) values ($1, $2, 30) on conflict (workspace_id) do update set consult_with = excluded.consult_with", [firm, sam]);
    const book = async (into: string | null, name: string, when: string) => {
      const asked = randomUUID();
      const token = await one<string>("select public.submit_intake('marrow-lisle', $1, 'person', $2, 'a@example.com', null, 'Help with a lease.', '{}') as v", [asked, name]);
      if (into) expect((await merge(into, await one<string>("select client_id as v from public.intake_inquiries where id = $1", [asked]))).merged).toBe(true);
      await one("select public.book_consultation('marrow-lisle', $1, $2) as v", [token, when]);
      return one<string>("select event_id as v from public.intake_inquiries where id = $1", [asked]);
    };
    const [team, plain] = [await client("Team"), await client("Plain")];
    await onTeam(await matter(team, "team"), dana);
    const who = async (e: string) => [await sees(sam, "events", e), await sees(dana, "events", e), await sees(priya, "events", e)];
    const row = (e: string) => one("select jsonb_build_array(client_id, visibility, title) as v from public.events where id = $1", [e]);
    // Behind a matter Sam isn't on: on no client, and read by Sam and by whoever can open the client it was asked for.
    const hidden = await book(team, "Dee Marsh", at(3, "10:00"));
    expect(await row(hidden)).toEqual([null, "private", "Consultation: Dee Marsh"]);
    expect(await who(hidden)).toEqual([true, true, false]);
    // On a client Sam can open: on the client, as any booking is.
    const seen = await book(plain, "Ola Reed", at(3, "11:30"));
    expect(await row(seen)).toEqual([plain, "default", "Consultation: Ola Reed"]);
    expect(await who(seen)).toEqual([true, true, true]);
  });

  it("may still be from a third client the firm has", async () => {
    const [other, lead] = [await named("Quill Partners"), await named("Quill Partners (web inquiry)")];
    await named("Quill Partners LLC");
    const asked = await inquiry(lead, "Quill Partners");
    await merge(other, lead);
    expect(await one("select matches_client as v from public.intake_inquiries where id = $1", [asked])).toBe(true);
  });
});

describe("a wall", () => {
  const pair = async (a: [string, string[]][], b: [string, string[]][]) => {
    const [x, y] = [await client("X"), await client("Y")];
    for (const [c, ms] of [[x, a], [y, b]] as const) for (const [access, team] of ms) for (const who of [dana, ...team]) await onTeam(await matterOnce(c, access, ms.indexOf(ms.find((m) => m[0] === access && m[1] === team)!)), who);
    return [x, y] as const;
  };
  const made = new Map<string, string>();
  const matterOnce = async (c: string, access: string, i: number) => {
    const key = `${c}:${access}:${i}`;
    if (!made.has(key)) made.set(key, await matter(c, access));
    return made.get(key)!;
  };

  it.each<[string, [string, string[]][], [string, string[]][], string | null]>([
    ["walled, and open", [["walled", []]], [["open", []]], "walled"],
    ["walled with an open matter, and open", [["walled", []], ["open", []]], [["open", []]], null],
    ["one wall, and another", [["walled", [sam]]], [["walled", [priya]]], "walled"],
    ["the same wall on both", [["walled", [sam]]], [["walled", [sam]]], null],
    ["walled, and nothing", [["walled", []]], [], null],
    ["a team's, and open", [["team", []]], [["open", []]], "team"],
    ["open, and open", [["open", []]], [["open", []]], null],
  ])("%s", async (_what, a, b, said) => {
    const [x, y] = await pair(a, b);
    expect([await opens(x, y), await opens(y, x)]).toEqual([[said, said], [said, said]]);
    if (said === "walled") {
      expect([await merge(x, y), await merge(y, x)]).toEqual([{ merged: false, reason: "walled" }, { merged: false, reason: "walled" }]);
      expect(await one("select count(*)::int as v from public.record_merges where merged_id = any ($1::uuid[])", [[x, y]])).toBe(0);
    } else {
      expect(await merge(x, y)).toMatchObject({ merged: true });
    }
  });

  it("that whoever is merging can't see keeps two apart all the same, and isn't called one", async () => {
    // Sam is on one matter of `keep`; its other is walled off, from Sam too. Anyone can open `gone`.
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    await onTeam(await matter(keep, "team"), sam);
    const shut = await matter(keep, "walled");
    await onTeam(shut, dana);
    await matter(gone);
    await PLANT.portal_access!(gone, "");
    expect((await effects(keep, gone, "client", sam))!.kept).toEqual([{ ...NOTHING, opens: "apart" }, { ...NOTHING, opens: "restricted" }]);
    expect([await merge(keep, gone, "client", sam), await merge(gone, keep, "client", sam)]).toEqual([{ merged: false, reason: "apart" }, { merged: false, reason: "restricted" }]);
    // Dana, who can see it, is told what it is, and nothing else either way.
    expect((await effects(keep, gone))!.kept).toEqual([{ ...NOTHING, opens: "walled" }, { ...NOTHING, opens: "walled" }]);
    // Two people the same.
    const [a, b] = [await person("Ann"), await person("Anne")];
    const team = await matter(await client("Theirs"), "team");
    await onTeam(team, sam);
    for (const m of [team, shut]) await party(m, a);
    await party(await matter(await client("Open")), b);
    expect((await effects(a, b, "person", sam))!.kept).toEqual([{ ...NOTHING, opens: "apart" }, { ...NOTHING, opens: "restricted" }]);
    expect(await merge(a, b, "person", sam)).toEqual({ merged: false, reason: "apart" });
  });

  it("keeps two people apart the same way, and a person at a client from one nobody outside sees", async () => {
    const [shut, open] = [await matter(await client("Shut"), "walled"), await matter(await client("Open"))];
    for (const m of [shut]) await onTeam(m, dana);
    const [a, b] = [await person("Ann"), await person("Anne")];
    await party(shut, a);
    await party(open, b);
    expect(await opens(a, b, "person")).toEqual(["walled", "walled"]);
    expect(await merge(b, a, "person")).toEqual({ merged: false, reason: "walled" });
    // At a client the whole firm sees, someone who is only on the walled matter would be seen by everyone.
    const employed = await person("Anna", await client("No matters yet"));
    expect(await merge(employed, a, "person")).toEqual({ merged: false, reason: "walled" });
    // The other way round nobody gains anything: a person on no matter goes behind it.
    const loose = await person("Annie");
    expect(await opens(loose, a, "person")).toEqual([null, null]);
    expect((await merge(a, loose, "person")).merged).toBe(true);
    expect(await sees(sam, "people", loose)).toBe(false);
  });

  it("stands around what was merged: whoever can't open the kept record can't open the merged one", async () => {
    const [first, second, last] = [await client("First"), await client("Second"), await client("Last")];
    for (const c of [first, second, last]) await onTeam(await matter(c, "walled"), dana);
    const everyone = async () => Promise.all([first, second, last].flatMap((c) => [sees(dana, "clients", c), sees(sam, "clients", c)]));
    await PLANT.events!(second, "");
    const dark = [true, false, true, false, true, false];
    expect(await everyone()).toEqual(dark);
    expect((await merge(first, second)).merged).toBe(true);
    expect((await merge(last, first)).merged).toBe(true);
    expect(await everyone()).toEqual(dark);
    expect(await as(sam, "select count(*)::int as v from public.record_merges where merged_id = any ($1::uuid[])", [[first, second]])).toBe(0);
    // Restored with nothing of its own, still behind it; and merged back the other way, no circle.
    await restore("client", second);
    expect(await sees(sam, "clients", second)).toBe(false);
    expect((await merge(second, last)).merged).toBe(true);
    expect(await everyone()).toEqual(dark);
    // With a matter of its own again, that matter decides.
    await pg.query("update public.matters set access = 'open' where client_id = $1", [second]);
    expect(await everyone()).toEqual([true, true, true, true, true, true]);
  });

  it("isn't got past by a share of the kept client", async () => {
    // Priya, who `keep` is shared with, would open the team matter that comes to it, and so what the wall keeps.
    const [keep, gone] = [await client("Kept"), await client("Gone")];
    await onTeam(await matter(keep, "walled"), dana);
    await onTeam(await matter(gone, "team"), dana);
    await share(priya, { client: keep });
    expect(await sees(priya, "clients", keep)).toBe(false);
    expect(await merge(keep, gone)).toEqual({ merged: false, reason: "walled" });
    // The same with nothing on the kept client, and both on the other.
    const [bare, both] = [await client("Bare"), await client("Both")];
    for (const access of ["team", "walled"]) await onTeam(await matter(both, access), dana);
    await share(priya, { client: bare });
    expect((await effects(bare, both))!.kept.map((k) => [k.opens, k.shared])).toEqual([["walled", 0], [null, 0]]);
    expect(await merge(bare, both)).toEqual({ merged: false, reason: "walled" });
    // The other way round the share shows no more than it did.
    expect((await merge(both, bare)).merged).toBe(true);
    expect(await sees(priya, "clients", both)).toBe(false);
  });

  it("stands around the audit log's lines about people only its team knows", async () => {
    const other = await matter(await client("Other"), "walled");
    const shut = await matter(await client("Shut"), "walled", sam);
    const [keep, gone] = [await person("Lee"), await person("Leigh")];
    for (const p of [keep, gone]) await party(shut, p);
    const lines = (who: string, ids: string[]) => as<string[] | null>(who, "select array_agg(e.summary order by e.id) as v from public.audit_events e where e.target_type = 'person' and e.target_id = any ($1::text[])", [ids]);
    expect((await merge(keep, gone, "person", sam)).merged).toBe(true);
    await as(sam, "select public.bulk_restore('person', $1::uuid[]) as v", [[gone]]);
    // Dana owns the firm, and can open neither.
    expect(await lines(dana, [keep, gone])).toBeNull();
    expect(await lines(sam, [keep, gone])).toEqual(["Deleted the person Leigh Ross", "Merged the person Leigh Ross into Lee Ross", "Restored the person Leigh Ross"]);
    // On two walled matters, behind the one the person who did it is on, not the older one.
    const [both, twin] = [await person("Leah"), await person("Lia")];
    await onTeam(shut, dana);
    for (const m of [other, shut]) await party(m, both);
    await party(shut, twin);
    expect((await merge(both, twin, "person", sam)).merged).toBe(true);
    expect([await lines(sam, [both, twin]), await lines(priya, [both, twin])]).toEqual([["Deleted the person Lia Ross", "Merged the person Lia Ross into Leah Ross"], null]);
    // One on a matter the owners can open as well: read by them, as before.
    const [plain, twice] = [await person("Ann"), await person("Anne")];
    const team = await matter(await client("Team"), "team");
    await onTeam(team, sam);
    for (const p of [plain, twice]) await party(team, p);
    await merge(plain, twice, "person", sam);
    expect(await lines(dana, [plain, twice])).toHaveLength(2);
  });

  it("isn't left around a lead that was merged by mistake and restored", async () => {
    const [team, lead] = [await client("Team"), await client("Lead")];
    await onTeam(await matter(team, "team"), dana);
    const said = await PLANT.activities!(lead, "");
    await merge(team, lead);
    expect([await sees(sam, "clients", lead), await sees(sam, "clients", team)]).toEqual([false, false]);
    await restore("client", lead);
    expect([await sees(sam, "clients", lead), await sees(sam, "clients", team)]).toEqual([true, false]);
    // What was said on it moved with the merge, and stays with the client it moved to.
    expect(await sees(sam, "activities", said as string)).toBe(false);
    // The same for a person who was on no matter.
    const [party1, loose] = [await person("Ann"), await person("Anne")];
    const shut = await matter(await client("Shut"), "walled");
    await onTeam(shut, dana);
    await party(shut, party1);
    await merge(party1, loose, "person");
    expect(await sees(sam, "people", loose)).toBe(false);
    await restore("person", loose);
    expect(await sees(sam, "people", loose)).toBe(true);
  });

  it("stays around a restored client while its matters are with the one it was merged into", async () => {
    const [keep, gone, more] = [await client("Kept"), await client("Gone"), await client("More")];
    await onTeam(await matter(gone, "walled"), dana);
    await merge(keep, gone);
    await restore("client", gone);
    expect(await sees(sam, "clients", gone)).toBe(false);
    // And it can't be used to show the firm what the wall keeps: merging another into it brings that one behind the wall.
    expect((await effects(gone, more))!.kept[0]).toMatchObject({ opens: null });
    expect((await merge(gone, more)).merged).toBe(true);
    expect([await sees(sam, "clients", gone), await sees(sam, "clients", more)]).toEqual([false, false]);
  });

  it("tells who can't open it afterwards, and what they have to do that goes with it", async () => {
    const [team, plain] = [await client("Team"), await client("Plain")];
    await onTeam(await matter(team, "team"), dana);
    const deadline = (who: string, on: string, done: string | null = null) =>
      pg.query(
        `insert into public.events (workspace_id, kind, title, client_id, organizer_id, responsible_id, all_day, start_date, end_date, time_zone, created_by, done_at, done_by)
         values ($1, 'deadline', 'Answer due', $2, $3, $4, true, $5::date, $5::date + 1, 'America/New_York', $3, $6::timestamptz, case when $6 is not null then $3::uuid end)`, [firm, plain, dana, who, on, done]);
    const meeting = (who: string, starts: string) =>
      one<string>(
        `insert into public.events (workspace_id, kind, title, client_id, organizer_id, starts_at, ends_at, time_zone, created_by)
         values ($1, 'meeting', 'Call', $2, $3, $4::timestamptz, $4::timestamptz + interval '1 hour', 'America/New_York', $3) returning id as v`, [firm, plain, who, starts]);
    // Sam's: a deadline that's past and not done, and a meeting ahead. Not: one that's done, and a meeting that's over.
    await deadline(sam, "2026-01-05");
    await deadline(sam, "2026-02-05", "2026-02-04T12:00:00Z");
    const ahead = await meeting(sam, "2030-01-05T15:00:00Z");
    await meeting(sam, "2020-01-05T15:00:00Z");
    // Priya's: a task that's open. Not: one that's done, and a meeting they said no to.
    await pg.query("insert into public.event_guests (event_id, workspace_id, user_id, response) values ($1, $2, $3, 'no')", [ahead, firm, priya]);
    for (const done of [null, "2026-01-01T00:00:00Z"]) await pg.query("insert into public.tasks (workspace_id, client_id, title, created_by, assignee_id, completed_at) values ($1, $2, 'Call them', $3, $4, $5)", [firm, plain, dana, priya, done]);
    const said = (await effects(team, plain))!.kept;
    expect(said[0].closes).toEqual([{ name: "Sam Reyes", work: 2 }, { name: "Priya Natarajan", work: 1 }]);
    expect(said[1].closes).toEqual(said[0].closes);
    await merge(team, plain);
    expect([await sees(sam, "clients", plain), await sees(priya, "clients", plain)]).toEqual([false, false]);
    // Two clients the whole firm opens: nobody.
    expect((await effects(await client("A"), await client("B")))!.kept.flatMap((k) => k.closes)).toEqual([]);
  });

  it("counts what they have to do about it on matters of their own, their promises and their meetings, and nothing the person merging can't open", async () => {
    const [team, harlow] = [await client("Harlow"), await client("Harlow Bros")];
    await onTeam(await matter(team, "team"), dana);
    const lee = await person("Lee", harlow);
    const depose = (m: string) => pg.query("insert into public.tasks (workspace_id, matter_id, person_id, title, created_by, assignee_id) values ($1, $2, $3, 'Depose Lee', $4, $4)", [firm, m, lee, sam]);
    const call = (visibility: string) =>
      pg.query("insert into public.events (workspace_id, kind, title, client_id, visibility, organizer_id, starts_at, ends_at, time_zone, created_by) values ($1, 'meeting', 'Call', $2, $3, $4, now() + interval '1 day', now() + interval '25 hours', 'UTC', $4)", [firm, harlow, visibility, sam]);
    const own = await matter(await client("Ada Estate"));
    await party(own, lee);
    await depose(own);
    await as(sam, "insert into public.client_promises (workspace_id, client_id, words, due_on, owner_id) values ($1, $2, 'We will call on Friday', current_date + 3, $3) returning id as v", [firm, harlow, sam]);
    await as(sam, "insert into public.meeting_sessions (workspace_id, client_id, title, organizer_id, starts_at, ends_at, time_zone, created_by) values ($1, $2, 'Call', $3, now() + interval '1 day', now() + interval '25 hours', 'UTC', $3) returning id as v", [firm, harlow, sam]);
    await call("default");
    const work = async (a: string, b: string, kind = "client") => (await effects(a, b, kind))!.kept[0].closes.find((c) => c.name === "Sam Reyes")?.work;
    expect(await work(team, harlow)).toBe(4);
    // A task on a matter only Sam can open, and an event only Sam can: said of neither.
    const shut = await matter(await client("Shut"), "walled", sam);
    await depose(shut);
    await call("private");
    expect(await work(team, harlow)).toBe(4);
    // Merged into someone at a client Sam can't open, Lee takes the task on Sam's own matter along.
    const [kept, leigh] = [await person("Lee", team), await person("Leigh")];
    await pg.query("update public.tasks set person_id = $2 where person_id = $1 and matter_id = $3", [lee, leigh, own]);
    expect(await work(kept, leigh, "person")).toBe(1);
    await merge(kept, leigh, "person");
    expect(await as(sam, "select count(*)::int as v from public.tasks where matter_id = $1", [own])).toBe(0);
  });

  it("doesn't tell the person merging who is on a matter they can't open", async () => {
    // Sam is on one matter of `keep`, and not on the other. Everyone opens `plain`, which has none.
    const [keep, plain] = [await client("Kept"), await client("Plain")];
    await onTeam(await matter(keep, "team"), sam);
    const hidden = await matter(keep, "team");
    const closes = async (who: string) => (await effects(keep, plain, "client", who))!.kept[0].closes.map((c) => c.name);
    expect([await closes(sam), await closes(dana)]).toEqual([["Priya Natarajan"], ["Priya Natarajan"]]);
    await onTeam(hidden, priya);
    expect([await closes(sam), await closes(dana)]).toEqual([["Priya Natarajan"], []]);
  });

  it("says who in the client portal will see both, and who will see neither", async () => {
    const [team, plain] = [await client("Team"), await client("Plain")];
    await onTeam(await matter(team, "team"), dana);
    const left = await one<string>("insert into auth.users (id, email) values (gen_random_uuid(), $1) returning id as v", [`left${++n}@example.com`]);
    /** Let into the portal for a client: with a link `by` made, used or not yet, or with none that opens it. */
    const lets = async (c: string, name: string, by: string | null, how: "used" | "sent" | "expired" = "used") => {
      const email = `p${++n}@example.com`;
      const account = how === "used" && by ? await one<string>("insert into public.portal_accounts (workspace_id, email, password_hash) values ($1, $2, $3) returning id as v", [firm, email, "x".repeat(80)]) : null;
      const access = await one<string>("insert into public.portal_access (workspace_id, client_id, email, name, granted_by, account_id) values ($1, $2, $3, $4, $5, $6) returning id as v", [firm, c, email, name, dana, account]);
      if (by) {
        await pg.query("insert into public.portal_links (workspace_id, access_id, address, token_hash, made_by, expires_at, used_at, account_id) values ($1, $2, 'marrow-lisle', $3, $4, now() + $5::interval, $6, $7)", [
          firm, access, createHash("sha256").update(email).digest("hex"), by, how === "expired" ? "-1 day" : "7 days", account && new Date().toISOString(), account]);
      }
      return account;
    };
    await lets(team, "Ada Moss", dana);
    const tom = await lets(plain, "Tom Vale", dana);
    // Sam, who made these, can't open the merged client.
    const kay = await lets(plain, "Kay Ross", sam);
    await lets(plain, "Kim Ross", sam, "sent");
    await lets(plain, "Lou Ross", sam, "expired");
    await lets(plain, "Rae Moss", left);
    const off = await one<string>("insert into public.portal_access (workspace_id, client_id, email, name, granted_by, revoked_at, revoked_by) values ($1, $2, 'off@example.com', 'Lee Moss', $3, now(), $3) returning id as v", [firm, plain, dana]);
    expect(off).toBeTruthy();
    const said = { sees: ["Ada Moss", "Lou Ross", "Tom Vale"], loses: ["Kay Ross", "Kim Ross"] };
    expect((await effects(team, plain))!.kept.map((k) => k.portal)).toEqual([said, said]);
    const shows = (account: string | null, c: string) => one<boolean>("select private.portal_shows($1, $2, null) as v", [account, c]);
    expect([await shows(tom, plain), await shows(kay, plain)]).toEqual([true, true]);
    await merge(team, plain);
    expect([await shows(tom, team), await shows(kay, team)]).toEqual([true, false]);
  });

  it("asks the one rule about who opens a matter, however many are asked about", async () => {
    // Every way in there is: the team, an owner, a cover, a share of the matter and of its client; and each one over.
    const c = await client("Everyone");
    const [cover, over, own, ended, whole] = [await matter(c, "team"), await matter(c, "team"), await matter(c, "team"), await matter(c, "team"), await matter(await client("Shared"), "team")];
    const covering = async (m: string, who: string, expires: string) => {
      const id = await one<string>("insert into public.covers (workspace_id, principal_id, substitute_id, granted_by, starts_at, expires_at) values ($1, $2, $3, $2, now() - interval '9 days', now() + $4::interval) returning id as v", [firm, dana, who, expires]);
      return pg.query("insert into public.cover_matters (cover_id, matter_id, workspace_id) values ($1, $2, $3)", [id, m, firm]);
    };
    await covering(cover, sam, "5 days");
    await covering(over, sam, "-1 day");
    await share(priya, { matter: own });
    await share(priya, { matter: ended }, await one<string>("select (now() - interval '1 day')::text as v"));
    await share(sam, { client: await one<string>("select client_id as v from public.matters where id = $1", [whole]) });
    const ids = (await pg.query<{ id: string }>("select id from public.matters where workspace_id = $1", [firm])).rows.map((r) => r.id);
    const differ = await one("select jsonb_agg(m.id) as v from public.matters m where m.id = any ($1::uuid[]) and (select array_agg(x order by x) from unnest(private.members_opening($2, array[m.id])) x) is distinct from (select array_agg(wm.user_id order by wm.user_id) from public.workspace_members wm where wm.workspace_id = $2 and private.agreement_member_reads_matter(wm.user_id, m.id))", [ids, firm]);
    expect(differ).toBeNull();
    const who = async (m: string) => (await one<string[]>("select private.members_opening($1, array[$2]::uuid[]) as v", [firm, m])).sort();
    expect([await who(cover), await who(over), await who(own), await who(ended), await who(whole)]).toEqual([[dana, sam].sort(), [dana], [dana, priya].sort(), [dana], [dana, sam].sort()]);
  });

  it("tells its effects only to whoever could merge the two", async () => {
    const [a, b] = [await client("A"), await client("B")];
    await onTeam(await matter(a, "walled"), dana);
    await matter(b);
    expect(await effects(a, b, "client", sam)).toBeNull();
    expect(await effects(b, await client("C"), "client", priya)).toBeNull();
    expect(await effects(a, a)).toBeNull();
    expect(await effects(a, b, "matter")).toBeNull();
  });
});

describe("a merge made before this migration", () => {
  let applyRest: () => Promise<void>;
  let close: () => Promise<void>;
  beforeAll(async () => {
    const before = await createTestDbBefore("20261224012910_merges_move_everything.sql");
    ({ applyRest } = before);
    close = () => before.db.close();
    pg = before.db;
    await seedTestFirm(pg);
    await joined();
    db = testSpectorDb(pg);
  }, 180_000);
  afterAll(() => close?.());

  it("has everything it left behind moved, once, and nothing of a restored record's own", async () => {
    // Three clients in a row: gone into keep, keep into last. And one merged and restored, with something of its own.
    const [gone, keep, last, back, into] = [await client("Gone"), await client("Kept"), await client("Last"), await client("Back"), await client("Into")];
    const theirs = await matter(gone);
    await matter(last);
    // Those there were then: a table made since held nothing for it to leave behind.
    const then = new Set((await pointing("clients")).map((p) => p.t));
    for (const [t, plant] of Object.entries(PLANT)) if (then.has(t)) await plant(gone, theirs).catch((e: Error) => { throw new Error(`${t}: ${e.message}`); });
    const paid = await one<Record<string, unknown> & { id: string }>("select to_jsonb(i) as v from public.invoices i where i.status = 'paid' and i.client_id = $1 limit 1", [SEED.clients.bellhaven]);
    const [kay, kaye] = [await person("Kay", last), await person("Kaye", last)];
    await as(dana, "insert into public.client_promises (workspace_id, client_id, words, due_on, audience_id) values ($1, $2, 'We will call Kay', current_date + 3, $3) returning id as v", [firm, last, kaye]);
    const own = await PLANT.events!(back, "");
    // On its matter, which stays with the client it was merged into; and a promise to someone who left it.
    const moved = await matter(back);
    await PLANT.time_entries!(back, moved);
    const lee = await person("Lee", keep);
    const promised = await as<string>(dana, "insert into public.client_promises (workspace_id, client_id, words, due_on, audience_id) values ($1, $2, 'We will call Lee', current_date + 3, $3) returning id as v", [firm, keep, lee]);
    await pg.query("update public.people set client_id = null where id = $1", [lee]);
    // A lead merged into a client only its team opens, and restored since.
    const [team, lead] = [await client("Team"), await client("Lead")];
    await onTeam(await matter(team, "team"), dana);
    // Each merge at its own moment, as they are in life.
    const step = async (k: string, g: string, kind = "client") => { expect((await merge(k, g, kind)).merged).toBe(true); await new Promise((r) => setTimeout(r, 5)); };
    await step(keep, gone);
    await step(last, keep);
    await step(into, back);
    await step(last, SEED.clients.bellhaven);
    await step(kay, kaye, "person");
    await step(team, lead);
    for (const c of [back, lead]) await restore("client", c);
    // Saved from a page left open: an update sent to the first of three, which one merge alone doesn't take to the last.
    await PLANT.client_updates!(gone, "");
    // Two people only Sam's walled matter knows, whose lines in the audit log Dana reads.
    const shut = await matter(await client("Shut"), "walled", sam);
    const [leigh, leah] = [await person("Leigh"), await person("Leah")];
    for (const p of [leigh, leah]) await party(shut, p);
    expect((await merge(leigh, leah, "person", sam)).merged).toBe(true);
    const lines = (who: string) => as<number>(who, "select count(*)::int as v from public.audit_events where target_type = 'person' and target_id = any ($1::text[])", [[leigh, leah]]);
    expect([await lines(dana), await lines(sam)]).toEqual([2, 2]);
    const stuck = async (c: string) => { const left: string[] = []; for (const { t, c: col } of await pointing("clients")) if (await on(t, col, c)) left.push(t); return left; };
    expect(await stuck(gone)).toEqual(expect.arrayContaining(["events", "invoices", "meeting_sessions", "time_entries"]));

    await applyRest();
    // What did nothing since the merge stays where it was: a rate, and a share.
    const but = (left: string[]) => left.filter((x) => x !== "channels");
    expect(but(await stuck(gone))).toEqual(["access_grants", "billing_rates"]);
    expect(but(await stuck(keep))).toEqual([]);
    expect(but(await stuck(back))).toEqual(["events"]);
    expect(await one("select client_id as v from public.events where id = $1", [own])).toBe(back);
    expect(await one("select client_id as v from public.time_entries where matter_id = $1", [moved])).toBe(into);
    expect(await one("select client_id as v from public.client_promises where id = $1", [promised])).toBe(last);
    expect([await sees(sam, "clients", lead), await sees(sam, "clients", back)]).toEqual([true, true]);
    // The names they went by, a person's too.
    expect(await one("select array_agg(alias order by alias) as v from public.name_aliases where person_id = $1", [kay])).toEqual(["Kaye Ross"]);
    expect(await one("select to_jsonb(i) as v from public.invoices i where i.id = $1", [paid.id])).toMatchObject({ ...paid, client_id: last });
    expect(await on("client_promises", "audience_id", kaye)).toBe(0);
    expect(await on("client_promises", "audience_id", kay)).toBe(1);
    expect(await on("client_updates", "client_id", last)).toBe(2);
    // The two lines are behind their wall, and no count is left that not everyone may read.
    expect([await lines(dana), await lines(sam)]).toEqual([0, 2]);
    expect(await one("select count(*)::int as v from public.record_merges where moved <> '{}'")).toBe(0);
    expect(await one("select matters_left as v from public.record_merges where merged_id = $1", [gone])).toBe(true);
    await expect(pg.query("update public.audit_events set summary = 'Something else' where target_id = $1", [leigh])).rejects.toThrow();
    // The invoice's lock is back on, and so is the promise's check.
    await expect(as(dana, "update public.client_promises set audience_id = $2 where id = $1 returning id as v", [promised, await person("Kim")])).rejects.toThrow(/isn't at this client/);
    await expect(pg.query("update public.invoices set client_id = $2 where id = $1", [paid.id, back])).rejects.toThrow(/finalized invoice does not change/);
  }, 180_000);
});
