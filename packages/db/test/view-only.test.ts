import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { asUser, createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg, type TestTx } from "./harness";

/**
 * Firm setup slice 4b: a share to look at and not work on. Who it leaves looking, the guard on the tables, and that no
 * table is forgotten. The shares here are written straight into the table; giving one is viewer-level.test.ts.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;
const ALEX = "5eed0000-0000-4000-8000-0000000a1e00"; // attorney, on no matter's team
const MORGAN = "5eed0000-0000-4000-8000-00000000a6a0"; // admin

let pg: TestPg;
let db: SpectorDb;
let n = 0;
const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows[0]?.v as T);
const outcome = async (p: Promise<unknown>) => p.then(() => "ok", (e: Error & { code?: string; hint?: string }) => (e.hint?.startsWith("view_only") ? e.hint : `${e.code} ${e.message}`));

const client = (name = `Marlowe Freight ${++n}`) =>
  one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id as v", [firm, name, dana]);
const matter = (c: string, access = "team") =>
  one<string>("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, $3, $4, $5, $5) returning id as v", [firm, c, `Matter ${++n}`, access, dana]);
const person = (name: string) =>
  one<string>("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, $2, 'Reyes', $3) returning id as v", [firm, name, dana]);
const share = (who: string, at: { matter?: string; client?: string }, level: "viewer" | "member" = "viewer", o: { ends?: number; revoked?: boolean } = {}) =>
  one<string>(
    `insert into public.access_grants (workspace_id, grantee_id, matter_id, client_id, level, granted_by, created_at, ends_at, revoked_at, revoked_by)
     values ($1, $2, $3, $4, $5, $6, now() - interval '2 days', now() + make_interval(days => $7), case when $8 then now() end, case when $8 then $6::uuid end) returning id as v`,
    [firm, who, at.matter ?? null, at.client ?? null, level, dana, o.ends ?? null, o.revoked ?? false]);
async function cover(who: string, m: string, o: { actions?: string[]; over?: boolean } = {}) {
  const id = await one<string>(
    `insert into public.covers (workspace_id, principal_id, substitute_id, granted_by, actions, starts_at, expires_at)
     values ($1, $2, $3, $2, $4::text[], now() - interval '5 days', now() + make_interval(days => $5)) returning id as v`,
    [firm, dana, who, o.actions ?? ["tasks"], o.over ? -1 : 3]);
  await pg.query("insert into public.cover_matters (cover_id, matter_id, workspace_id) values ($1, $2, $3)", [id, m, firm]);
  return id;
}
const onTeam = (who: string, m: string) => pg.query("insert into public.matter_team (matter_id, user_id, role, added_by) values ($1, $2, 'member', $3)", [m, who, dana]);
const task = (m: string | null, who: string = dana, c: string | null = null) =>
  one<string>("insert into public.tasks (workspace_id, matter_id, client_id, title, assignee_id, created_by) values ($1, $2, $3, 'Call the clerk', $4, $5) returning id as v", [firm, m, c, who, dana]);
/** A document of Dana's, or of somebody else's: filed on a matter, or under a client and no matter. */
const document = (at: { matter?: string; client?: string }, owner: string = dana, general = "editor") =>
  one<string>(
    `insert into public.documents (workspace_id, client_id, matter_id, title, content, owner_id, general_role, created_by)
     values ($1, coalesce($2, (select client_id from public.matters where id = $3::uuid)), $3, 'Lease', '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb, $4, $5, $4) returning id as v`,
    [firm, at.client ?? null, at.matter ?? null, owner, general]);
const comment = (doc: string, by: string = dana) =>
  one<string>("insert into public.document_comments (workspace_id, document_id, author_id, body, anchor) values ($1, $2, $3, 'Check the date', $4::jsonb) returning id as v", [firm, doc, by, ANCHOR]);
/** An event on a matter, tomorrow. */
const event = (m: string, by: string = dana) =>
  one<string>(
    `insert into public.events (workspace_id, matter_id, client_id, title, organizer_id, created_by, starts_at, ends_at, time_zone)
     values ($1, $2, (select client_id from public.matters where id = $2::uuid), 'Case call', $3, $3, now() + interval '1 day', now() + interval '25 hours', 'America/New_York') returning id as v`, [firm, m, by]);
const meeting = (m: string) =>
  one<string>(
    `insert into public.meeting_sessions (workspace_id, matter_id, client_id, title, organizer_id, created_by, starts_at, ends_at, time_zone)
     values ($1, $2, (select client_id from public.matters where id = $2::uuid), 'Case call', $3, $3, now(), now() + interval '1 hour', 'America/New_York') returning id as v`, [firm, m, dana]);
const ANCHOR = JSON.stringify({ quote: "pay rent", prefix: "The Tenant shall ", suffix: ".", from: 17, to: 25 });
/** Signed in as somebody, with the rights of the database's own functions: what a write inside one of them meets. */
const inside = async (who: string, work: (tx: TestTx) => Promise<unknown>) => {
  const undo = new Error("undo");
  return outcome(
    pg.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who]);
      await work(tx);
      throw undo;
    }).catch((e) => { if (e !== undo) throw e; }),
  );
};

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  for (const [id, email] of [[ALEX, "alex"], [MORGAN, "morgan"]] as const) await createUser(pg, id, `${email}@example.com`);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'admin')", [firm, ALEX, MORGAN]);
  await pg.query("update public.workspace_members set created_at = now() - interval '1 year' where workspace_id = $1", [firm]);
}, 120_000);

// ───────────────────────────── every table has an answer ─────────────────────────────

/** A person's own things about a matter, or what only its managers and the database write. None needs the guard. */
const NOT_GUARDED: Record<string, string> = {
  access_grants: "written by the access functions, which ask private.can_decide_access: a viewer never manages the matter",
  access_requests: "a viewer's own: it's how they ask to work on the matter",
  audit_events: "the log. Only the database writes it",
  cover_matters: "written by grant_cover, which asks for a way in without a cover or a share",
  notifications: "each person's own",
  document_user_state: "each person's own: what they starred and where they were",
  conversation_reads: "the log of what a chat read. A viewer's own chats read the matter",
  conversation_marks: "each person's own",
  answer_feedback: "each person's own",
  member_memories: "each person's own",
  channel_prefs: "each person's own",
  record_exports: "the log of who exported what. A viewer may export what they can read",
  people: "the firm's. Which client they're a contact of, and as what, is guarded by those columns: tried below",
  message_drafts: "each person's own: what they began to write",
  saved_messages: "each person's own",
  thread_follows: "each person's own: which threads they follow, and what they've read",
  messages: "what's said in a chat of their own. A chat shared with them is only read, whoever they are",
  conversation_documents: "a file they put in a chat of their own",
  ai_work_log: "the log of what Spector was asked. Only the database writes it, and a viewer may ask about the matter",
  profile_requests: "a lawyer's own: somebody wrote to them in the directory. It names the client they became",
};

describe("every table that hangs on a matter, or on a client", () => {
  // tgtype: for each row (1), before (2), on insert (4), delete (8) and update (16).
  const ON_EVERY_WRITE = 1 + 2 + 4 + 8 + 16;
  const linked = async () =>
    (await pg.query<{ t: string; guarded: boolean }>(
      `with recursive tabs as (
         select c.oid, c.relname::text as t,
           c.relname in ('matters', 'clients') or exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname in ('matter_id', 'client_id') and not a.attisdropped) as m
         from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')),
       -- All the way down: a reaction hangs on a comment, which hangs on a document, which has a matter.
       hangs as (
         select oid from tabs where m
         union
         select k.conrelid from pg_constraint k join hangs h on h.oid = k.confrelid where k.contype = 'f')
       select d.t, exists (select 1 from pg_trigger g where g.tgrelid = d.oid and g.tgfoid = 'private.refuse_viewer()'::regprocedure and g.tgtype = $1 and g.tgenabled = 'O') as guarded
       from tabs d join hangs h on h.oid = d.oid
       order by 1`,
      [ON_EVERY_WRITE],
    )).rows;

  it("is guarded, or somebody said why not", async () => {
    const open = (await linked()).filter((r) => !r.guarded).map((r) => r.t);
    // A new table lands here: give it the guard (private.refuse_viewer), or say above whose own it is.
    expect(open.filter((t) => !(t in NOT_GUARDED))).toEqual([]);
    // And the list names nothing that's guarded by now, or gone.
    expect(Object.keys(NOT_GUARDED).filter((t) => !open.includes(t))).toEqual([]);
  });

  it("is refused by the guard before anything else is said of the write", async () => {
    const late = await pg.query<{ t: string; first: string }>(
      `select c.relname::text as t, (select min(g.tgname::text collate "C") from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgtype & 2 = 2) as first
       from pg_class c where exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgfoid = 'private.refuse_viewer()'::regprocedure)`);
    expect(late.rows.filter((r) => r.first !== "a_view_only")).toEqual([]);
  });

  it("and is asked again of the row as it's written, where the row says whose it is: another trigger may have moved it", async () => {
    const once = await pg.query<{ t: string }>(
      `select g.tgrelid::regclass::text as t from pg_trigger g
       where g.tgfoid = 'private.refuse_viewer()'::regprocedure and g.tgname = 'a_view_only' and (g.tgnargs = 0 or encode(g.tgargs, 'escape') = 'matter\\000')
         -- for each row (1), after (not 2), on insert (4) and update (16); the same columns.
         and not exists (select 1 from pg_trigger a where a.tgrelid = g.tgrelid and a.tgfoid = g.tgfoid and a.tgtype = 1 + 4 + 16 and a.tgargs = g.tgargs
                         and a.tgattr::text = g.tgattr::text and a.tgenabled = 'O')`);
    expect(once.rows).toEqual([]);
  });
});

// ───────────────────────────── who only looks ─────────────────────────────

describe("the widest way in counts", () => {
  const cases: [string, boolean, boolean, (c: string, m: string) => Promise<unknown>][] = [
    ["a share to view", true, true, (_c, m) => share(ALEX, { matter: m })],
    ["a share to view all of the client's matters", true, true, (c) => share(ALEX, { client: c })],
    ["both of those", true, true, async (c, m) => { await share(ALEX, { matter: m }); await share(ALEX, { client: c }); }],
    ["a share to work on it", true, false, (_c, m) => share(ALEX, { matter: m }, "member")],
    ["the client to view and the matter to work on", true, false, async (c, m) => { await share(ALEX, { client: c }); await share(ALEX, { matter: m }, "member"); }],
    ["the matter to view and the client to work on", true, false, async (c, m) => { await share(ALEX, { matter: m }); await share(ALEX, { client: c }, "member"); }],
    ["to view, and a share to work that ended", true, true, async (c, m) => { await share(ALEX, { matter: m }); await share(ALEX, { client: c }, "member", { ends: -1 }); }],
    ["to view, and a share to work that was revoked", true, true, async (c, m) => { await share(ALEX, { matter: m }); await share(ALEX, { client: c }, "member", { revoked: true }); }],
    ["to view, and on the team", true, false, async (_c, m) => { await share(ALEX, { matter: m }); await onTeam(ALEX, m); }],
    ["to view, and covering for its lead", true, false, async (_c, m) => { await share(ALEX, { matter: m }); await cover(ALEX, m); }],
    ["to view, and a cover that's over", true, true, async (_c, m) => { await share(ALEX, { matter: m }); await cover(ALEX, m, { over: true }); }],
    ["a share to view that ended", false, false, (_c, m) => share(ALEX, { matter: m }, "viewer", { ends: -1 })],
    ["nothing", false, false, async () => {}],
    ["to view a matter that's open to the firm since", true, false, async (_c, m) => { await share(ALEX, { matter: m }); await pg.query("update public.matters set access = 'open' where id = $1", [m]); }],
    ["to view a matter that's walled since", false, false, async (_c, m) => { await share(ALEX, { matter: m }); await pg.query("update public.matters set access = 'walled' where id = $1", [m]); }],
  ];
  it.each(cases)("%s", async (_what, reads, looks, give) => {
    const c = await client();
    const m = await matter(c);
    await give(c, m);
    expect([await as(ALEX, "select private.can_read_matter($1) as v", [m]), await as(ALEX, "select private.views_matter_only($1) as v", [m])]).toEqual([reads, looks]);
    expect(await one("select private.member_views_only($1, $2) as v", [ALEX, m])).toBe(looks);
    // The client follows: it's the one matter they could open.
    expect(await as(ALEX, "select private.views_client_only($1) as v", [c])).toBe(looks);
    expect(await one("select private.member_views_client_only($1, $2) as v", [ALEX, c])).toBe(looks);
  });

  it("an owner or an admin works on whatever they open, and nobody asks it of somebody else", async () => {
    const m = await matter(await client());
    await share(MORGAN, { matter: m });
    expect(await as(MORGAN, "select private.views_matter_only($1) as v", [m])).toBe(false);
    expect(await outcome(as(ALEX, "select private.member_views_only($1, $2) as v", [MORGAN, m]))).toContain("42501");
    expect(await outcome(as(ALEX, "select private.member_views_client_only($1, $2) as v", [MORGAN, m]))).toContain("42501");
  });

  it("a client they work on one matter of is theirs to change", async () => {
    const c = await client();
    await share(ALEX, { client: c });
    const [seen, worked] = [await matter(c), await matter(c)];
    expect(await as(ALEX, "select private.views_client_only($1) as v", [c])).toBe(true);
    await onTeam(ALEX, worked);
    expect(await as(ALEX, "select private.views_client_only($1) as v", [c])).toBe(false);
    expect(await as(ALEX, "select private.views_matter_only($1) as v", [seen])).toBe(true);
  });
});

// ───────────────────────────── the guard ─────────────────────────────

describe("a matter somebody can view", () => {
  let c: string, m: string, parent: Record<string, string>;
  beforeAll(async () => {
    c = await client();
    m = await matter(c);
    await share(ALEX, { matter: m });
    await share(sam, { matter: m }, "member");
    parent = {
      matter_closings: await one("insert into public.matter_closings (workspace_id, matter_id, version) values ($1, $2, 1) returning id as v", [firm, m]),
      waiting_items: await one("insert into public.waiting_items (workspace_id, matter_id, expected_result, counterparty, review_on, owner_id, created_by) values ($1, $2, 'Signed lease', 'Acme', current_date, $3, $3) returning id as v", [firm, m, dana]),
      negotiations: await one("insert into public.negotiations (workspace_id, matter_id, title) values ($1, $2, 'Lease buyout') returning id as v", [firm, m]),
      matter_parties: await one("insert into public.matter_parties (workspace_id, matter_id, person_id, role, created_by) values ($1, $2, $3, 'witness', $4) returning id as v", [firm, m, await person("Ines"), dana]),
      documents: await document({ matter: m }),
    };
    parent.document_comments = await comment(parent.documents!);
    parent.evidence_files = await one(
      `insert into public.evidence_files (workspace_id, matter_id, name, sha256, bytes, content_type, storage_path, status, page_count, uploaded_by)
       values ($1, $2, 'Lease.pdf', repeat('b', 64), 100, 'application/pdf', 'x/view-only.pdf', 'ready', 1, $3) returning id as v`, [firm, m, dana]);
    parent.evidence_pages = await one("insert into public.evidence_pages (workspace_id, matter_id, file_id, page_no, text, text_source, quality) values ($1, $2, $3, 1, 'Rent is due.', 'layer', 'ok') returning id as v", [firm, m, parent.evidence_files]);
    parent.record_reviews = await one("insert into public.record_reviews (workspace_id, matter_id, started_by) values ($1, $2, $3) returning id as v", [firm, m, dana]);
    parent.review_tables = await one("insert into public.review_tables (workspace_id, matter_id, name, created_by) values ($1, $2, 'Lease terms', $3) returning id as v", [firm, m, dana]);
    parent.review_rows = await one("insert into public.review_rows (table_id, file_id, workspace_id, matter_id, file_sha256, added_by) values ($1, $2, $3, $4, repeat('b', 64), $5) returning id as v", [parent.review_tables, parent.evidence_files, firm, m, dana]);
    parent.events = await event(m);
    parent.schedule_changes = await one("insert into public.schedule_changes (workspace_id, matter_id, order_title, order_date, kind) values ($1, $2, 'Scheduling order', current_date, 'adds') returning id as v", [firm, m]);
    parent.meeting_sessions = await meeting(m);
    parent.meeting_notes = await one("insert into public.meeting_notes (session_id, workspace_id, author_id, visibility) values ($1, $2, $3, 'matter') returning id as v", [parent.meeting_sessions, firm, dana]);
    parent.meeting_participants = await one("insert into public.meeting_participants (session_id, workspace_id, user_id, added_by) values ($1, $2, $3, $3) returning id as v", [parent.meeting_sessions, firm, dana]);
    parent.case_theory_versions = await one("insert into public.case_theory_versions (workspace_id, client_id, matter_id, version, reason) values ($1, $2, $3, 1, 'First') returning id as v", [firm, c, m]);
    parent.intake_assumptions = await one("insert into public.intake_assumptions (workspace_id, client_id, matter_id, question, state) values ($1, $2, $3, 'When did they move in?', 'unknown') returning id as v", [firm, c, m]);
    parent.discovery_sets = await one("insert into public.discovery_sets (workspace_id, matter_id, direction, kind, title) values ($1, $2, 'received', 'interrogatories', 'First set') returning id as v", [firm, m]);
    parent.discovery_items = await one("insert into public.discovery_items (set_id, number, body) values ($1, 1, 'State the notice given.') returning id as v", [parent.discovery_sets]);
    parent.discovery_response_versions = await one("insert into public.discovery_response_versions (item_id, body, version, recorded_by) values ($1, 'None.', 1, $2) returning id as v", [parent.discovery_items, dana]);
    parent.agreements = await one("insert into public.agreements (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, 'Engagement letter', $4, $4) returning id as v", [firm, c, m, dana]);
    parent.release_requests = await one(
      "insert into public.release_requests (workspace_id, client_id, matter_id, kind, title, purpose, document_id, created_by) values ($1, $2, $3, 'advice', 'Advice letter', 'Advise on the lease', $4, $5) returning id as v", [firm, c, m, parent.documents, dana]);
    parent.portal_access = await one("insert into public.portal_access (workspace_id, client_id, email, name) values ($1, $2, 'ada@acme.example', 'Ada Moss') returning id as v", [firm, c]);
    parent.workflow_runs = await one("insert into public.workflow_runs (workspace_id, client_id, matter_id, title, created_by) values ($1, $2, $3, 'After the call', $4) returning id as v", [firm, c, m, dana]);
    parent.workflow_proposals = await one("insert into public.workflow_proposals (workspace_id, run_id, position, kind, client_id, matter_id, created_by) values ($1, $2, 0, 'task.create', $3, $4, $5) returning id as v", [firm, parent.workflow_runs, c, m, dana]);
    parent.channels = await one("select id as v from public.channels where matter_id = $1", [m]);
    parent.channel_messages = await one("insert into public.channel_messages (workspace_id, channel_id, author_id, body_text) values ($1, $2, $3, 'The dock opens in May') returning id as v", [firm, parent.channels, dana]);
    parent.conversations = await one("insert into public.conversations (workspace_id, matter_id, created_by) values ($1, $2, $3) returning id as v", [firm, m, dana]);
    parent.verification_runs = await one("insert into public.verification_runs (workspace_id, matter_id, task, spector_model, status, created_by) values ($1, $2, 'cite_check', 'auto', 'completed', $3) returning id as v", [firm, m, dana]);
    parent.citations = await one("insert into public.citations (run_id, workspace_id, raw_text) values ($1, $2, '1 F.4th 1') returning id as v", [parent.verification_runs, firm]);
    // An invoice's own functions write what's under it, and a client's account asks for what's in the portal. Only that
    // each hangs on this matter counts here, so they're put in without them.
    await pg.transaction(async (tx) => {
      await tx.query("set local session_replication_role = 'replica'");
      const put = async (t: string, sql: string, params: unknown[]) => { parent[t] = (await tx.query<{ id: string }>(`insert into public.${t} ${sql} returning id`, params)).rows[0]!.id; };
      const mailbox = (await tx.query<{ id: string }>("insert into public.mailboxes (workspace_id, owner_id, address) values ($1, $2, 'dana@view-only.example') returning id", [firm, dana])).rows[0]!.id;
      await put("mail_threads", "(workspace_id, mailbox_id, subject, client_id, matter_id, last_message_at) values ($1, $2, 'The lease', $3, $4, now())", [firm, mailbox, c, m]);
      await put("portal_requests", "(workspace_id, matter_id, part_id, access_id, wants, what, open_until) values ($1, $2, gen_random_uuid(), gen_random_uuid(), 'file', 'The lease', now() + interval '7 days')", [firm, m]);
      await put("invoices", "(workspace_id, client_id, matter_id, created_by) values ($1, $2, $3, $4)", [firm, c, m, dana]);
      await put("retainer_requests", "(workspace_id, matter_id, amount_cents, asked_on, due_on, idempotency_key) values ($1, $2, 5000, current_date, current_date, gen_random_uuid())", [firm, m]);
      await put("payments", "(workspace_id, invoice_id, method, status, amount_cents, received_on, idempotency_key) values ($1, $2, 'check', 'succeeded', 5000, current_date, gen_random_uuid())", [firm, parent.invoices]);
      await put("payment_disputes", "(workspace_id, invoice_id, payment_id, provider_id, reason, amount_cents, opened_on, respond_by) values ($1, $2, $3, 'dp_view', 'duplicate', 5000, current_date, current_date + 7)", [firm, parent.invoices, parent.payments]);
      await put("credit_notes", "(workspace_id, invoice_id, sequence, number, reason, total_cents, issued_on, issued_at, idempotency_key) values ($1, $2, 1, 'CN-1', 'courtesy', 5000, current_date, now(), gen_random_uuid())", [firm, parent.invoices]);
      await put("client_credits", "(workspace_id, invoice_id, payment_id, credit_note_id, amount_cents, left_cents, kept_on) values ($1, $2, $3, $4, 5000, 5000, current_date)", [firm, parent.invoices, parent.payments, parent.credit_notes]);
    });
  });

  it("takes no write to any guarded table, even inside the database's own functions", async () => {
    const guarded = (await pg.query<{ t: string; how: string }>(
      `select g.tgrelid::regclass::text as t, encode(g.tgargs, 'escape') as how from pg_trigger g where g.tgfoid = 'private.refuse_viewer()'::regprocedure and g.tgtype & 2 = 2 order by 1`)).rows;
    expect(guarded.length).toBeGreaterThan(20);
    const ofClient = new Set((await pg.query<{ t: string }>(
      `select a.attrelid::regclass::text as t from pg_attribute a join pg_class k on k.oid = a.attrelid where k.relnamespace = 'public'::regnamespace and a.attname = 'client_id'
         and not exists (select 1 from pg_attribute m where m.attrelid = a.attrelid and m.attname = 'matter_id' and not m.attisdropped)`)).rows.map((r) => r.t));
    const said: Record<string, string> = {};
    for (const { t, how } of guarded) {
      const [kind, table, column] = how.split("\\000");
      if (kind === "matter" || kind === "client" || kind === "record" || t === "name_aliases" || t === "people" || t === "meeting_notes") continue; // Below, each its own way.
      if (t === "conversations") continue; // A chat of their own about it is theirs: tried below, with sharing it.
      if (t === "matter_onboarding_steps") continue; // A signed engagement's: private.onboarding_member_reads' tests make one.
      if (kind === "parent" && !parent[table!]) throw new Error(`${t} is guarded through ${table}: make one above, to try it`);
      const [col, value] = kind === "parent" ? [column!, parent[table!]!] : ofClient.has(t) ? ["client_id", c] : ["matter_id", m];
      for (const [who, name] of [[ALEX, "viewer"], [sam, "worker"]] as const) {
        const got = await inside(who, (tx) => tx.query(`insert into public.${t} (${col}) values ($1)`, [value]));
        if ((got === "view_only") !== (name === "viewer")) said[`${t}, ${name}`] = got;
      }
    }
    expect(said).toEqual({});
  });

  it("can't be changed, worked on or added to by them, and can by whoever shares its work", async () => {
    const t = await task(m);
    const tries: [string, string, unknown[]][] = [
      ["a task", "insert into public.tasks (workspace_id, matter_id, title) values ($1, $2, 'Ask for the file') returning id as v", [firm, m]],
      ["a task's end", "update public.tasks set completed_at = now() where id = $1 returning id as v", [t]],
      ["a call", "insert into public.activities (workspace_id, matter_id, kind, body) values ($1, $2, 'note', 'Spoke to them') returning id as v", [firm, m]],
      ["a wait", "insert into public.waiting_items (workspace_id, matter_id, expected_result, counterparty, review_on) values ($1, $2, 'A reply', 'Acme', current_date) returning id as v", [firm, m]],
      ["its name", "update public.matters set name = 'Mine now' where id = $1 returning id as v", [m]],
    ];
    for (const [what, sql, params] of tries) {
      expect([what, await outcome(asUser(pg, ALEX, (tx) => tx.query(sql, params)))]).toEqual([what, "view_only"]);
      expect([what, await outcome(asUser(pg, sam, (tx) => tx.query(sql, params)))]).toEqual([what, "ok"]);
    }
    // A member deletes a task by marking it; a function that takes the row away meets the guard as well.
    expect(await inside(ALEX, (tx) => tx.query("delete from public.tasks where id = $1", [t]))).toBe("view_only");
    // They read all of it as the team does.
    expect(await as(ALEX, "select title as v from public.tasks where id = $1", [t])).toBe("Call the clerk");
  });

  it("isn't left by moving a row off it, or entered by moving one on", async () => {
    const theirs = await task(null, ALEX);
    const its = await task(m);
    expect(await inside(ALEX, (tx) => tx.query("update public.tasks set matter_id = $2 where id = $1", [theirs, m]))).toBe("view_only");
    expect(await inside(ALEX, (tx) => tx.query("update public.tasks set matter_id = null where id = $1", [its]))).toBe("view_only");
    expect(await inside(ALEX, (tx) => tx.query("update public.tasks set title = 'My own' where id = $1", [theirs]))).toBe("ok");
  });

  it("and whoever works on another matter of the client makes a new one there", async () => {
    const c = await client();
    await share(ALEX, { client: c });
    await matter(c);
    await onTeam(ALEX, await matter(c));
    const made = await outcome(asUser(pg, ALEX, (tx) => tx.query("insert into public.matters (workspace_id, client_id, name, access, lead_id) values ($1, $2, 'Another', 'team', $3)", [firm, c, ALEX])));
    expect(made).toBe("ok");
  });

  it("isn't reached by the name of a client merged into its own", async () => {
    const [kept, gone] = [await client(), await client()];
    await matter(kept);
    await as(dana, "select public.merge_records('client', $1, $2) as v", [kept, gone]);
    await share(ALEX, { client: kept });
    const note = (who: string) => inside(who, (tx) => tx.query("insert into public.activities (workspace_id, client_id, kind, body) values ($1, $2, 'note', 'Spoke to them')", [firm, gone]));
    expect([await note(ALEX), await note(sam)]).toEqual(["view_only", "ok"]);
  });

  it("keeps its parties' other names", async () => {
    const add = (tx: TestTx) => tx.query("insert into public.name_aliases (workspace_id, party_id, alias) values ($1, $2, 'Old Harbor')", [firm, parent.matter_parties]);
    expect(await inside(ALEX, add)).toBe("view_only");
    expect(await inside(sam, add)).not.toBe("view_only");
  });

  it("keeps the note on top of it, and of its client: that's everybody's, not each person's own", async () => {
    const at = { matter: m, client: c };
    for (const object of ["matter", "client"] as const) {
      const note = await one<string>(`insert into public.activities (workspace_id, ${object}_id, kind, body, created_by) values ($1, $2, 'note', 'Read this first', $3) returning id as v`, [firm, at[object], dana]);
      const pin = (tx: TestTx) => tx.query("insert into public.record_pins (workspace_id, object, record_id, activity_id) values ($1, $2, $3, $4)", [firm, object, at[object], note]);
      expect([object, await outcome(asUser(pg, ALEX, pin)), await outcome(asUser(pg, sam, pin))]).toEqual([object, "view_only", "ok"]);
      await pg.query("insert into public.record_pins (workspace_id, object, record_id, activity_id, pinned_by) values ($1, $2, $3, $4, $5)", [firm, object, at[object], note, dana]);
      expect([object, await outcome(asUser(pg, ALEX, (tx) => tx.query("delete from public.record_pins where object = $1 and record_id = $2", [object, at[object]])))]).toEqual([object, "view_only"]);
    }
  });

  it("lets their client be, and a new matter for it", async () => {
    expect(await inside(ALEX, (tx) => tx.query("update public.clients set name = 'Mine' where id = $1", [c]))).toBe("view_only");
    expect(await inside(ALEX, (tx) => tx.query("insert into public.matters (workspace_id, client_id, name) values ($1, $2, 'Another')", [firm, c]))).toBe("view_only");
    expect(await inside(ALEX, (tx) => tx.query("insert into public.client_updates (client_id) values ($1)", [c]))).toBe("view_only");
    expect(await inside(sam, (tx) => tx.query("update public.clients set name = 'Ours' where id = $1", [c]))).toBe("ok");
    // Who its contacts are is the client's. The person is the firm's, and anybody's to keep up to date.
    const ines = await person("Ines");
    expect(await inside(ALEX, (tx) => tx.query("update public.people set client_id = $2 where id = $1", [ines, c]))).toBe("view_only");
    await pg.query("update public.people set client_id = $2 where id = $1", [ines, c]);
    expect(await inside(ALEX, (tx) => tx.query("update public.people set client_id = null where id = $1", [ines]))).toBe("view_only");
    expect(await inside(ALEX, (tx) => tx.query("update public.people set phone = '212 555 0100' where id = $1", [ines]))).toBe("ok");
    expect(await inside(sam, (tx) => tx.query("update public.people set client_id = null where id = $1", [ines]))).toBe("ok");
  });

  it("is written by the server, and by whoever else, as before", async () => {
    expect(await outcome(task(m))).toBe("ok");
    const own = await matter(await client());
    await onTeam(ALEX, own);
    expect(await outcome(asUser(pg, ALEX, (tx) => tx.query("insert into public.tasks (workspace_id, matter_id, title) values ($1, $2, 'On my own matter')", [firm, own])))).toBe("ok");
  });

  it("goes back to being theirs to work on the moment the share says so, and stops when it ends", async () => {
    const it = await matter(await client());
    const id = await share(ALEX, { matter: it });
    const write = () => outcome(asUser(pg, ALEX, (tx) => tx.query("insert into public.tasks (workspace_id, matter_id, title) values ($1, $2, 'Now')", [firm, it])));
    expect(await write()).toBe("view_only");
    await pg.query("update public.access_grants set level = 'member' where id = $1", [id]);
    expect(await write()).toBe("ok");
    await pg.query("update public.access_grants set level = 'viewer', ends_at = now() - interval '1 second' where id = $1", [id]);
    expect(await write()).toMatch(/^42501/);
  });
});

// ───────────────────────────── documents and records ─────────────────────────────

describe("a document on a matter somebody can view", () => {
  const role = (who: string, doc: string) => one<string | null>("select private.document_role_of($1, $2) as v", [who, doc]);
  const shareDoc = (doc: string, who: string, r: string) =>
    pg.query("insert into public.document_shares (document_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, $4, $5)", [doc, firm, who, r, dana]);

  it("is theirs to read, whatever role it gives them, its owner too", async () => {
    const m = await matter(await client());
    const [open, named, own] = [await document({ matter: m }), await document({ matter: m }, dana, "viewer"), await document({ matter: m }, ALEX)];
    await shareDoc(named, ALEX, "editor");
    const roles = async (who: string) => Promise.all([open, named, own].map((d) => role(who, d)));
    expect(await roles(ALEX)).toEqual([null, null, null]);
    const id = await share(ALEX, { matter: m });
    expect(await roles(ALEX)).toEqual(["viewer", "viewer", "viewer"]);
    // As they ask it of themselves, and as Dana's Share dialog asks it of them.
    expect([await as(ALEX, "select private.document_role_of($1, $2) as v", [ALEX, own]), await as(dana, "select private.document_role_of($1, $2) as v", [ALEX, own])]).toEqual(["viewer", "viewer"]);
    // A share to work gives back what each document says.
    await pg.query("update public.access_grants set level = 'member' where id = $1", [id]);
    expect(await roles(ALEX)).toEqual(["editor", "editor", "editor"]);
    expect(await roles(dana)).toEqual(["editor", "editor", "editor"]);
  });

  it("the same for one filed under their client and no matter, until they work on one of its matters", async () => {
    const c = await client();
    const doc = await document({ client: c });
    await share(ALEX, { matter: await matter(c) });
    expect(await role(ALEX, doc)).toBe("viewer");
    expect(await outcome(as(ALEX, "select public.document_rename($1, 'Mine') as v", [doc]))).toBe("view_only");
    await onTeam(ALEX, await matter(c));
    expect(await role(ALEX, doc)).toBe("editor");
    expect(await outcome(as(ALEX, "select public.document_rename($1, 'Ours') as v", [doc]))).toBe("ok");
  });

  it("is opened, starred and read with its comments, and changed by nobody who can only look", async () => {
    const c = await client();
    const m = await matter(c);
    const [doc, mine] = [await document({ matter: m }), await document({ client: await client() }, ALEX)];
    const note = await comment(doc);
    await share(ALEX, { matter: m });
    await share(sam, { matter: m }, "member");
    // Alex works on the client their own document is filed under.
    await onTeam(ALEX, await matter(await one("select client_id as v from public.documents where id = $1", [mine])));

    expect(await outcome(as(ALEX, "select public.document_opened($1) as v", [doc]))).toBe("ok");
    expect(await outcome(as(ALEX, 'select public.document_star(doc => $1, "on" => true) as v', [doc]))).toBe("ok");
    expect(await as(ALEX, "select body as v from public.document_comments where id = $1", [note])).toBe("Check the date");

    const revision = await one<number>("select revision as v from public.documents where id = $1", [doc]);
    const tries: [string, string, unknown[]][] = [
      ["save", `select public.document_save($1, $2, '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb, 'x') as v`, [doc, revision]],
      ["rename", "select public.document_rename($1, 'Mine') as v", [doc]],
      ["comment", "select public.document_comment_add($1, $2::jsonb, 'A word') as v", [doc, ANCHOR]],
      ["react", "select public.document_comment_react($1, '👍', true) as v", [note]],
      ["copy", "select public.document_copy($1) as v", [doc]],
      ["a new one", "select public.document_create($1, $2, $3, 'Another', null) as v", [firm, c, m]],
      ["edit", "select held as v from public.document_lock_acquire($1)", [doc]],
      ["remove", "select public.document_remove($1) as v", [doc]],
    ];
    const got = async (who: string) => {
      const said: Record<string, string> = {};
      for (const [what, sql, params] of tries) {
        said[what] = await inside(who, async (tx) => {
          await tx.query("set local role authenticated");
          await tx.query(sql, params);
        });
      }
      return said;
    };
    // Docs' own answer to a viewer where it asks first, and the guard's everywhere else.
    const refused = await got(ALEX);
    expect(Object.entries(refused).filter(([, said]) => said !== "view_only" && said !== "P0001 read_only")).toEqual([]);
    expect(await got(sam)).toEqual(Object.fromEntries(tries.map(([what]) => [what, "ok"])));

    // One of their own isn't filed on the matter either, and a document of the matter's isn't taken off it.
    expect(await outcome(as(ALEX, "select public.document_move($1, $2, $3) as v", [mine, c, m]))).toBe("view_only");
    const home = await one<string>("select client_id as v from public.documents where id = $1", [mine]);
    expect(await outcome(as(ALEX, "select public.document_move($1, $2, null) as v", [doc, home]))).toMatch(/view_only|read_only/);
    expect(await outcome(as(ALEX, "select public.document_rename($1, 'Still mine') as v", [mine]))).toBe("ok");
  });

  it("isn't handed to them to edit, and what a comment asks for is given to somebody who works on it", async () => {
    const m = await matter(await client());
    const doc = await document({ matter: m });
    await share(ALEX, { matter: m });
    await share(sam, { matter: m }, "member");
    const ask = (who: string) =>
      outcome(as(dana, "select public.document_comment_add($1, $2::jsonb, 'Can you check it?', array[$3::uuid], $3) as v", [doc, ANCHOR, who]));
    expect([await ask(ALEX), await ask(sam)]).toEqual(["view_only_owner", "ok"]);
    // Mentioned without being given anything, they read it.
    expect(await outcome(as(dana, "select public.document_comment_add($1, $2::jsonb, 'For your information', array[$3::uuid]) as v", [doc, ANCHOR, ALEX]))).toBe("ok");
    // Whoever edits it can be held up by nobody who stopped being an editor: their lease goes when the next asks.
    await pg.query("insert into public.document_locks (document_id, holder_id, acquired_at, heartbeat_at) values ($1, $2, now() - interval '5 minutes', now() - interval '2 minutes')", [doc, ALEX]);
    expect(await as(sam, "select held as v from public.document_lock_acquire($1)", [doc])).toBe(true);
  });
});

describe("dates and meetings on a matter somebody can view", () => {
  let m: string;
  beforeAll(async () => {
    m = await matter(await client());
    await share(ALEX, { matter: m });
    await share(sam, { matter: m }, "member");
  });

  it("they answer an invitation, and change nothing else on it", async () => {
    const e = await event(m);
    for (const who of [ALEX, sam]) await pg.query("insert into public.event_guests (event_id, workspace_id, user_id, added_by) values ($1, $2, $3, $4)", [e, firm, who, dana]);
    const guest = (set: string, whose = ALEX) => inside(ALEX, (tx) => tx.query(`update public.event_guests set ${set} where event_id = $1 and user_id = $2`, [e, whose]));
    expect(await guest("response = 'yes', note = 'Ten minutes late', responded_at = now()")).toBe("ok");
    expect(await guest("response = 'no', responded_at = now()", sam)).toBe("view_only");
    expect(await guest("added_by = user_id")).toBe("view_only");
    expect(await inside(ALEX, (tx) => tx.query("delete from public.event_guests where event_id = $1 and user_id = $2", [e, ALEX]))).toBe("view_only");
    // One day of an event that repeats.
    const day = (who: string) => inside(ALEX, (tx) => tx.query("insert into public.event_occurrence_answers (event_id, workspace_id, occurrence, user_id, response) values ($1, $2, '2027-01-04', $3, 'no')", [e, firm, who]));
    expect([await day(ALEX), await day(sam)]).toEqual(["ok", "view_only"]);
    expect(await inside(ALEX, (tx) => tx.query("update public.events set title = 'Moved' where id = $1", [e]))).toBe("view_only");
    expect(await inside(sam, (tx) => tx.query("update public.events set title = 'Moved' where id = $1", [e]))).toBe("ok");
  });

  it("they keep notes nobody else reads, and share none on the matter", async () => {
    const s = await meeting(m);
    const note = (visibility: string, author = ALEX) => inside(ALEX, (tx) => tx.query("insert into public.meeting_notes (session_id, workspace_id, author_id, body, visibility) values ($1, $2, $3, 'Mine', $4)", [s, firm, author, visibility]));
    expect([await note("private"), await note("matter"), await note("private", sam)]).toEqual(["ok", "view_only", "view_only"]);
    const [mine, theirs] = await Promise.all([ALEX, sam].map((who) => one<string>("insert into public.meeting_notes (session_id, workspace_id, author_id, body) values ($1, $2, $3, 'Mine') returning id as v", [s, firm, who])));
    const change = (id: string, set: string) => inside(ALEX, (tx) => tx.query(`update public.meeting_notes set ${set} where id = $1`, [id]));
    expect(await change(mine!, "body = 'Mine, longer'")).toBe("ok");
    expect(await change(mine!, "visibility = 'matter'")).toBe("view_only");
    expect(await change(theirs!, "body = 'Not mine'")).toBe("view_only");
    expect(await inside(ALEX, (tx) => tx.query("delete from public.meeting_notes where id = $1", [mine]))).toBe("ok");
  });

  it("they say they were at a meeting, and consent for themself", async () => {
    const s = await meeting(m);
    const [me, other] = await Promise.all([ALEX, sam].map((who) => one<string>("insert into public.meeting_participants (session_id, workspace_id, user_id, added_by) values ($1, $2, $3, $4) returning id as v", [s, firm, who, dana])));
    const was = (id: string) => inside(ALEX, (tx) => tx.query("update public.meeting_participants set attendance = 'attended', attendance_source = 'self', attendance_marked_by = $2, attendance_marked_at = now() where id = $1", [id, ALEX]));
    expect([await was(me!), await was(other!)]).toEqual(["ok", "view_only"]);
    expect(await inside(ALEX, (tx) => tx.query("update public.meeting_participants set invited = false where id = $1", [me]))).toBe("view_only");
    const agree = (id: string) => inside(ALEX, (tx) => tx.query("insert into public.meeting_consents (participant_id, workspace_id, purpose, decision, notice_version, recorded_by) values ($1, $2, 'transcription', 'refused', '1', $3)", [id, firm, ALEX]));
    expect([await agree(me!), await agree(other!)]).toEqual(["ok", "view_only"]);
    expect(await inside(ALEX, (tx) => tx.query("insert into public.meeting_participants (session_id, workspace_id, guest_name) values ($1, $2, 'Ines')", [s, firm]))).toBe("view_only");
  });

  it("what they say for themself is said on nothing but these", async () => {
    // Every table it answers for has the guard, or the answer would never be asked for.
    const listed = [...(await one<string>("select prosrc as v from pg_proc where oid = 'private.says_for_themself(text, text, uuid, jsonb, jsonb)'::regprocedure")).matchAll(/when '(\w+)' then/g)].map((x) => x[1]!);
    expect(listed.sort()).toEqual([
      "channel_members", "channel_messages", "channel_typing", "conversation_shares", "conversations", "event_guests", "event_occurrence_answers",
      "meeting_consents", "meeting_notes", "meeting_participants", "message_files", "scheduled_messages", "timers",
    ]);
    expect(await one("select private.says_for_themself('events', 'UPDATE', $1, '{}', '{}') as v", [ALEX])).toBe(false);
  });
});

describe("what leaves the firm, and money, on a matter somebody can view", () => {
  let c: string, m: string, doc: string;
  beforeAll(async () => {
    c = await client();
    m = await matter(c);
    doc = await document({ matter: m });
    await share(ALEX, { matter: m });
    await share(sam, { matter: m }, "member");
  });
  const save = (at: string, more: object = {}): [string, unknown[]] => ["select id as v from public.time_entry_save(null, null, $1::jsonb)", [JSON.stringify({ matter_id: at, minutes: 30, narrative: "Read the lease", ...more })]];

  it("is worked on by whoever shares the work, and refused to them by the same functions", async () => {
    const tries: [string, string, unknown[]][] = [
      ["an agreement", "insert into public.agreements (workspace_id, client_id, matter_id, title) values ($1, $2, $3, 'Engagement letter') returning id as v", [firm, c, m]],
      ["a package to send", "select public.create_release($1, 'advice', 'Advice letter', 'Advise on the lease', $2) as v", [m, doc]],
      ["time", ...save(m)],
      ["a timer", "select user_id as v from public.timer_start($1, 'Reading the lease')", [m]],
      ["an expense", "select id as v from public.expense_save(null, null, $1::jsonb)", [JSON.stringify({ matter_id: m, description: "Courier", quantity: 1, unit_cents: 4500 })]],
      ["an invoice", "select id as v from public.invoice_create_draft($1)", [m]],
    ];
    for (const [what, sql, params] of tries) {
      expect([what, await inside(ALEX, (tx) => tx.query("set local role authenticated").then(() => tx.query(sql, params)))]).toEqual([what, "view_only"]);
      expect([what, await inside(sam, (tx) => tx.query("set local role authenticated").then(() => tx.query(sql, params)))]).toEqual([what, "ok"]);
    }
  });

  it("their own email isn't filed on it, or on its client", async () => {
    const box = await one<string>("insert into public.mailboxes (workspace_id, owner_id, address) values ($1, $2, 'alex@view-only.example') returning id as v", [firm, ALEX]);
    const thread = await one<string>("insert into public.mail_threads (workspace_id, mailbox_id, subject, last_message_at) values ($1, $2, 'The lease', now()) returning id as v", [firm, box]);
    const file = (col: string, id: string) =>
      asUser(pg, ALEX, (tx) => tx.query<{ v: string }>(`update public.mail_threads set ${col} = $2 where id = $1 returning ${col} as v`, [thread, id])).then((r) => r.rows[0]?.v, (e) => outcome(Promise.reject(e)));
    expect([await file("matter_id", m), await file("client_id", c)]).toEqual(["view_only", "view_only"]);
    const theirs = await matter(await client());
    await onTeam(ALEX, theirs);
    expect(await file("matter_id", theirs)).toBe(theirs);
  });

  it("a timer they left running is theirs to pause, note and throw away, and its time isn't logged", async () => {
    const was = await matter(c);
    await onTeam(ALEX, was);
    await as(ALEX, "select user_id as v from public.timer_start($1, 'Drafting')", [was]);
    await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [was, ALEX]);
    await share(ALEX, { matter: was });
    const now = () => one<string>("select narrative || ', ' || case when run_started_at is null then 'paused' else 'running' end as v from public.timers where user_id = $1", [ALEX]);
    await as(ALEX, "select user_id as v from public.timer_pause()");
    await as(ALEX, "select user_id as v from public.timer_note('Drafting the reply')");
    expect(await now()).toBe("Drafting the reply, paused");
    await as(ALEX, "select user_id as v from public.timer_resume()");
    expect(await outcome(as(ALEX, "select id as v from public.timer_stop()"))).toBe("view_only");
    expect(await now()).toBe("Drafting the reply, running");
    // Nor is it moved to another matter they view.
    expect(await inside(ALEX, (tx) => tx.query("update public.timers set matter_id = $2 where user_id = $1", [ALEX, m]))).toBe("view_only");
    expect(await outcome(as(ALEX, "select public.timer_discard()::text as v"))).toBe("ok");
    expect((await pg.query("select 1 from public.timers where user_id = $1", [ALEX])).rows).toEqual([]);
    expect((await pg.query("select 1 from public.time_entries where matter_id = $1", [was])).rows).toEqual([]);
  });

  it("a billing run passes over it, and bills the rest", async () => {
    const theirs = await matter(c);
    await onTeam(ALEX, theirs);
    for (const at of [m, theirs]) await as(dana, ...save(at, { rate_cents: 40000 }));
    const offered = async (who: string) => (await asUser(pg, who, (tx) => tx.query<{ v: string }>("select matter_id as v from public.billing_run_candidates($1, current_date + 1)", [firm]).catch(() => tx.query<{ v: string }>("select 1")))).rows.map((r) => r.v).filter((id) => id === m || id === theirs);
    expect(await offered(ALEX)).toEqual([theirs]);
    expect((await offered(dana)).sort()).toEqual([m, theirs].sort());
    const run = (at: string[]) => as<string>(ALEX, "select public.billing_run_create($1, gen_random_uuid(), private.billing_today($1), $2::uuid[]) as v", [firm, at]);
    const made = await run([m, theirs]);
    expect((await pg.query<{ v: string }>("select matter_id as v from public.invoices where billing_run_id = $1", [made])).rows.map((r) => r.v)).toEqual([theirs]);
    expect(await outcome(run([m]))).toContain("nothing is left to bill");
  });

  it("an agreement that's past its day still expires from their page: that's nobody's doing", async () => {
    const id = await one<string>(
      `insert into public.agreements (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, 'Fee agreement', $4, $4) returning id as v`, [firm, c, m, dana]);
    await pg.transaction(async (tx) => {
      await tx.query("set local session_replication_role = 'replica'");
      await tx.query("update public.agreements set status = 'sent', sent_at = now() - interval '9 days', expires_at = now() - interval '1 day' where id = $1", [id]);
    });
    expect(await as(ALEX, "select (public.agreement_sweep() ->> 'expired')::int as v")).toBe(1);
    expect(await one("select status as v from public.agreements where id = $1", [id])).toBe("expired");
  });

  it("a signer's link isn't theirs to see or pass on, unless they're the signer", async () => {
    const sent = async (client: string, matter: string) => {
      const id = await one<string>(
        `insert into public.agreements (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, 'Fee agreement', $4, $4) returning id as v`, [firm, client, matter, dana]);
      const signer = (name: string, email: string, n: number) =>
        one<string>("insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order) values ($1, $2, $3, $4, 'signer', $3, $5) returning id as v", [id, firm, name, email, n]);
      const clients = await signer("client", "client@example.test", 1);
      const own = await signer("firm", (await one<string>("select upper(email) as v from public.profiles where id = $1", [ALEX]))!, 2);
      for (const [r, digit] of [[clients, "a"], [own, "b"]] as const) {
        await pg.query(
          `insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body, link_path)
           select r.agreement_id, r.workspace_id, r.id, 'request', r.name, r.email, 'Please sign', 'It is ready.', '/sign/' || repeat($2, 64) from public.agreement_recipients r where r.id = $1`,
          [r, digit]);
      }
      // One to nobody in particular, as when its signer was taken off.
      await pg.query("insert into public.agreement_outbox (agreement_id, workspace_id, kind, to_name, to_email, subject, body) values ($1, $2, 'voided', 'client', 'client@example.test', 'Withdrawn', 'It was withdrawn.')", [id, firm]);
      return { id, own };
    };
    const seen = async (who: string, id: string) =>
      (await asUser(pg, who, (tx) => tx.query<{ r: string | null }>("select recipient_id as r from public.agreement_outbox where agreement_id = $1", [id]))).rows.map((x) => x.r);
    const viewed = await sent(c, m);
    expect(await seen(ALEX, viewed.id)).toEqual([viewed.own]);
    expect(await seen(dana, viewed.id)).toHaveLength(3);
    // On a matter they work on, all of them, as ever.
    const other = await client();
    const worked = await matter(other);
    await onTeam(ALEX, worked);
    expect(await seen(ALEX, (await sent(other, worked)).id)).toHaveLength(3);
  });

  it("they approve nothing on it: they aren't offered, asked, or able to answer what they were asked before", async () => {
    const hint = (p: Promise<unknown>) => p.then(() => "ok", (e: { hint?: string }) => e.hint);
    // An agreement is approved by one of its own people at the firm.
    const letter = await one<string>("insert into public.agreements (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, 'Engagement letter', $4, $4) returning id as v", [firm, c, m, dana]);
    for (const [n, who] of [ALEX, sam].entries()) await pg.query("insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order) select $1, $2, 'The firm', p.email, 'signer', $4, 1 from public.profiles p where p.id = $3", [letter, firm, who, `firm${n}`]);
    const approve = (who: string) => hint(as(dana, "select public.request_agreement_approval($1, $2) as v", [letter, who]));
    expect(await approve(ALEX)).toBe("approval_approver");
    const pack = async (by: string) => {
      const id = await as<string>(by, "select public.create_release($1, 'advice', 'Advice letter', 'Advise on the lease', $2) as v", [m, doc]);
      await pg.query("insert into public.release_recipients (release_id, workspace_id, position, name, address) values ($1, $2, 0, 'Ada Moss', 'ada@acme.example')", [id, firm]);
      return id;
    };
    const id = await pack(sam);
    const send = (who: string) => hint(as(sam, "select public.request_release_approval($1, $2) as v", [id, who]));
    expect(await send(ALEX)).toBe("release_approver");
    // Asked and answered while they worked on it.
    await onTeam(ALEX, m);
    expect([await approve(ALEX), await send(ALEX)]).toEqual(["ok", "ok"]);
    const other = await pack(sam);
    expect(await hint(as(sam, "select public.request_release_approval($1, $2) as v", [other, ALEX]))).toBe("ok");
    const seen = (which: string) => one<string>("select private.release_fingerprint(private.release_snapshot($1)) as v", [which]);
    const decide = async (which: string) => hint(as(ALEX, "select public.decide_release($1, true, $2) as v", [which, await seen(which)]));
    expect(await decide(other)).toBe("ok");
    await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [m, ALEX]);
    expect(await decide(id)).toBe("release_approver");
    expect(await hint(as(ALEX, "select public.decide_agreement_approval($1, true) as v", [letter]))).toBe("approval_approver");
    // What they approved is asked of somebody else before it goes.
    expect(await hint(as(sam, "select public.hand_off_release($1, $2, 'marked') as v", [other, await seen(other)]))).toBe("release_approver_gone");
  });
});

describe("the channel of a matter somebody can view, and their own chats about it", () => {
  let c: string, m: string, room: string, team: string, said: string, own: string;
  const DOC = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "On my way" }] }] });
  const post = "select (public.message_post($1, $2::jsonb, 'On my way', gen_random_uuid())).id as v";
  const schedule = "select (public.message_schedule($1, $2::jsonb, 'On my way', now() + interval '1 hour')).id as v";
  const does = (sql: string, params: unknown[]) => inside(ALEX, (tx) => tx.query(sql, params));
  beforeAll(async () => {
    c = await client();
    m = await matter(c);
    room = await one("select id as v from public.channels where matter_id = $1", [m]);
    team = await one("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'open', 'viewers-too', $2) returning id as v", [firm, dana]);
    // What they said and joined while they worked on it.
    await share(ALEX, { matter: m }, "member");
    own = await as(ALEX, post, [room, DOC]);
    said = await as(dana, post, [room, DOC]);
    await pg.query("update public.access_grants set level = 'viewer' where matter_id = $1", [m]);
  });

  it("they read it, and write nothing in it, their own old message included", async () => {
    expect(await as(ALEX, "select count(*)::int as v from public.channel_messages where channel_id = $1 and kind = 'message'", [room])).toBe(2);
    const tries: [string, string, unknown[]][] = [
      ["a message", post, [room, DOC]],
      ["one for later", schedule, [room, DOC]],
      ["a reply", "select public.message_reply($1, $2::jsonb, 'Yes', gen_random_uuid(), null, false)", [said, DOC]],
      ["an edit", "select public.message_edit($1, $2::jsonb, 'Changed')", [own, DOC.replace("On my way", "Changed")]],
      ["taking theirs back", "select public.message_delete($1)", [own]],
      ["a reaction", "select public.message_react($1, '👍', true)", [said]],
      ["a pin", "select public.message_pin($1, true)", [said]],
      ["the topic", "select public.channel_set_topic($1, 'Dock')", [room]],
      ["a file", "select public.message_file_start($1, 'Plan.pdf', 'application/pdf', 100, null, null)", [room]],
      ["typing", "select public.channel_set_typing($1, true)", [room]],
      ["who's in it", "insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3)", [room, firm, sam]],
    ];
    for (const [what, sql, params] of tries) expect([what, await does(sql, params)]).toEqual([what, "view_only"]);
    // Elsewhere they write as ever.
    expect(await does(post, [team, DOC])).toBe("ok");
  });

  it("the client's channel follows its matters", async () => {
    const theirs = await one("select id as v from public.channels where client_id = $1", [c]);
    expect(await does(post, [theirs, DOC])).toBe("view_only");
  });

  it("what they've read, follow, saved and began is theirs, and so is leaving", async () => {
    const mine: [string, string, unknown[]][] = [
      ["reading", "select public.channel_mark_read($1, $2)", [room, said]],
      ["marking all read", "select public.message_mark_all_read($1, now())", [firm]],
      ["saving one", "select public.message_save($1, 'in_progress')", [said]],
      ["following a thread", "select public.thread_set_following($1, true)", [said]],
      ["a draft", "select public.message_save_draft($1, 'Not sent', '[]'::jsonb)", [room]],
      ["leaving", "select public.channel_leave($1)", [room]],
    ];
    for (const [what, sql, params] of mine) expect([what, await does(sql, params)]).toEqual([what, "ok"]);
    // How far somebody else has read isn't theirs, nor who manages the channel.
    expect(await does("update public.channel_members set last_read_at = now() where channel_id = $1 and user_id = $2", [room, dana])).toBe("view_only");
    expect(await does("update public.channel_members set role = 'manager' where channel_id = $1 and user_id = $2", [room, ALEX])).toBe("view_only");
    expect(await does("insert into public.channel_messages (workspace_id, channel_id, author_id, kind, body_text) values ($1, $2, $3, 'left', 'left')", [firm, room, dana])).toBe("view_only");
  });

  it("a message they scheduled before isn't sent, and says why; or they call it off", async () => {
    const at = async () => {
      await pg.query("update public.access_grants set level = 'member' where matter_id = $1", [m]);
      const id = await as<string>(ALEX, schedule, [room, DOC]);
      await pg.query("update public.access_grants set level = 'viewer' where matter_id = $1", [m]);
      return id;
    };
    const [due, off] = [await at(), await at()];
    expect(await as(ALEX, "select public.message_unschedule($1)::text as v", [off])).toBeDefined();
    await pg.query("update public.scheduled_messages set send_at = now() - interval '1 minute' where id = $1", [due]);
    const before = await one<number>("select count(*)::int as v from public.channel_messages where channel_id = $1", [room]);
    await pg.transaction((tx) => tx.query("select private.deliver_scheduled($1)", [due]));
    expect((await pg.query("select failure, sent_at from public.scheduled_messages where id = $1", [due])).rows).toEqual([{ failure: "You can view this matter, not change it.", sent_at: null }]);
    expect(await one("select count(*)::int as v from public.channel_messages where channel_id = $1", [room])).toBe(before);
  });

  it("a chat of their own about it is theirs, and isn't shared on it", async () => {
    const chat = (at: string | null) => as<string>(ALEX, "insert into public.conversations (workspace_id, matter_id, created_by) values ($1, $2, $3) returning id as v", [firm, at, ALEX]);
    const about = await chat(m);
    const tell = (id: string, who: string | null) => as(ALEX, "insert into public.conversation_shares (workspace_id, conversation_id, member_id) values ($1, $2, $3) returning conversation_id as v", [firm, id, who]);
    expect(await outcome(as(ALEX, "insert into public.messages (conversation_id, workspace_id, role, content, created_by) values ($1, $2, 'user', to_jsonb('What is due?'::text), $3) returning id as v", [about, firm, ALEX]))).toBe("ok");
    expect(await outcome(as(ALEX, "update public.conversations set title = 'Rent' where id = $1 returning id as v", [about]))).toBe("ok");
    expect(await outcome(tell(about, null))).toBe("view_only");
    expect(await outcome(tell(about, dana))).toBe("view_only");
    // Nor by sharing one first, and putting it on the matter after.
    const [loose, shared] = [await chat(null), await chat(null)];
    expect(await outcome(tell(shared, dana))).toBe("ok");
    const file = (id: string) => outcome(as(ALEX, "update public.conversations set matter_id = $2 where id = $1 returning id as v", [id, m]));
    expect([await file(loose), await file(shared)]).toEqual(["ok", "view_only"]);
    // One they'd shared while they worked on it can be taken back.
    await pg.query("insert into public.conversation_shares (workspace_id, conversation_id, member_id, created_by) values ($1, $2, null, $3)", [firm, about, ALEX]);
    expect(await outcome(as(ALEX, "delete from public.conversation_shares where conversation_id = $1 returning conversation_id as v", [about]))).toBe("ok");
    expect(await outcome(as(ALEX, "delete from public.conversations where id = $1 returning id as v", [about]))).toBe("ok");
  });

  it("a check of their own isn't filed on it", async () => {
    const run = await as<string>(ALEX, "insert into public.verification_runs (workspace_id, task, spector_model, status, created_by) values ($1, 'cite_check', 'auto', 'completed', $2) returning id as v", [firm, ALEX]);
    expect(await outcome(as(ALEX, "update public.verification_runs set matter_id = $2 where id = $1 returning id as v", [run, m]))).toBe("view_only");
  });
});

describe("work isn't given to somebody who can only look", () => {
  it("a task, a wait and a promise", async () => {
    const c = await client();
    const m = await matter(c);
    await share(ALEX, { matter: m });
    await share(sam, { matter: m }, "member");
    const give = (who: string) => outcome(asUser(pg, dana, (tx) => tx.query("insert into public.tasks (workspace_id, matter_id, title, assignee_id) values ($1, $2, 'Draft it', $3)", [firm, m, who])));
    expect([await give(ALEX), await give(sam)]).toEqual(["view_only_owner", "ok"]);
    const t = await task(m);
    expect(await outcome(asUser(pg, dana, (tx) => tx.query("update public.tasks set assignee_id = $2 where id = $1", [t, ALEX])))).toBe("view_only_owner");
    expect(await inside(dana, (tx) => tx.query("insert into public.waiting_items (workspace_id, matter_id, expected_result, counterparty, review_on, backup_id) values ($1, $2, 'A reply', 'Acme', current_date, $3)", [firm, m, ALEX]))).toBe("view_only_owner");
    expect(await inside(dana, (tx) => tx.query("insert into public.client_promises (client_id, matter_id, owner_id) values ($1, $2, $3)", [c, m, ALEX]))).toBe("view_only_owner");
    const e = await event(m);
    for (const who of ["responsible_id", "backup_id"]) expect(await inside(dana, (tx) => tx.query(`update public.events set ${who} = $2 where id = $1`, [e, ALEX]))).toBe("view_only_owner");
    const set = await one("insert into public.discovery_sets (workspace_id, matter_id, direction, kind, title) values ($1, $2, 'received', 'interrogatories', 'First set') returning id as v", [firm, m]);
    const request = (who: string) => inside(dana, (tx) => tx.query("insert into public.discovery_items (set_id, number, body, assigned_to) values ($1, 1, 'State your name.', $2)", [set, who]));
    expect([await request(ALEX), await request(sam)]).toEqual(["view_only_owner", "ok"]);
    const look = (who: string) => inside(dana, (tx) => tx.query("insert into public.intake_assumptions (workspace_id, client_id, matter_id, question, state, owner_id) values ($1, $2, $3, 'When did they move in?', 'investigable', $4)", [firm, c, m, who]));
    expect([await look(ALEX), await look(sam)]).toEqual(["view_only_owner", "ok"]);
    // What they had before they could only look stays with them, and somebody else can still change it.
    const had = await task(m, ALEX);
    expect(await outcome(asUser(pg, dana, (tx) => tx.query("update public.tasks set title = 'Draft it by Friday' where id = $1", [had])))).toBe("ok");
  });
});

describe("what goes on around them", () => {
  it("an ended cover is settled by whoever's page comes first, a viewer's too", async () => {
    const m = await matter(await client());
    await share(ALEX, { matter: m });
    const id = await cover(priya, m, { over: true });
    const t = await task(m, priya);
    await pg.query(
      `insert into public.cover_task_moves (workspace_id, cover_id, task_id, matter_id, original_assignee, request_revision, moved_revision, status, requested_by, decided_by, decided_at)
       select $1, $2, $3, $4, $5, revision, revision, 'approved', $5, $5, now() from public.tasks where id = $3`, [firm, id, t, m, dana]);
    expect(await as<number>(ALEX, "select public.settle_covers($1) as v", [firm])).toBeGreaterThan(0);
    expect(await one("select assignee_id as v from public.tasks where id = $1", [t])).toBe(dana);
    // And that opened nothing for them.
    expect(await outcome(as(ALEX, "update public.tasks set title = 'Mine' where id = $1 returning id as v", [t]))).toBe("view_only");
  });

  it("two contacts are merged though one is on a matter they view, and a client they view isn't", async () => {
    const m = await matter(await client());
    await share(ALEX, { matter: m });
    const [keep, gone] = [await person("Rosa"), await person("Rosa")];
    await pg.query("insert into public.matter_parties (workspace_id, matter_id, person_id, role, created_by) values ($1, $2, $3, 'witness', $4)", [firm, m, gone, dana]);
    expect(await outcome(as(ALEX, "select public.merge_records('person', $1, $2) as v", [keep, gone]))).toBe("ok");
    expect(await one("select count(*)::int as v from public.matter_parties where matter_id = $1 and person_id = $2", [m, keep])).toBe(1);
    const [seen, other] = [await client("Pellworth Marine"), await client("Pellworth Marine Holdings")];
    await share(ALEX, { matter: await matter(seen) });
    expect(await outcome(as(ALEX, "select public.merge_records('client', $1, $2) as v", [other, seen]))).toBe("view_only");
  });

  it("a cover without tasks isn't widened by a share to view", async () => {
    const m = await matter(await client());
    await cover(ALEX, m, { actions: [] });
    await share(ALEX, { matter: m });
    const write = () => outcome(asUser(pg, ALEX, (tx) => tx.query("insert into public.tasks (workspace_id, matter_id, title) values ($1, $2, 'x')", [firm, m])));
    expect(await write()).toContain("doesn't include working its tasks");
    await pg.query("update public.access_grants set level = 'member' where matter_id = $1", [m]);
    expect(await write()).toBe("ok");
  });

  it("a change to many is refused whole when one of them is only theirs to view, so whoever asks leaves those out", async () => {
    const [c, other] = [await client(), await client()];
    const [seen, own] = [await matter(c), await matter(other)];
    await share(ALEX, { matter: seen });
    await onTeam(ALEX, own);
    const change = (ids: string[]) => outcome(as(ALEX, "select public.bulk_update('matter', $1::uuid[], 'jurisdiction', to_jsonb('NY'::text)) as v", [ids]));
    const held = () => one("select array[(select jurisdiction from public.matters where id = $1), (select jurisdiction from public.matters where id = $2)] as v", [seen, own]);
    expect([await change([own, seen]), await held()]).toEqual(["view_only", [null, null]]);

    const among = (who: string, object: string, ids: string[]) => as(who, "select coalesce(array_agg(x), '{}') as v from private.view_only_among($1, $2::uuid[]) x", [object, ids]);
    expect([await among(ALEX, "matter", [own, seen]), await among(ALEX, "client", [other, c])]).toEqual([[seen], [c]]);
    expect([await among(dana, "matter", [own, seen]), await among(ALEX, "person", [seen])]).toEqual([[], []]);
    expect([await change([own]), await held()]).toEqual(["ok", [null, "NY"]]);
  });

  it("nothing gives the level yet", async () => {
    const m = await matter(await client());
    const id = await as<string>(dana, "select public.share_matter($1, $2) as v", [m, ALEX]);
    expect(await one("select level as v from public.access_grants where id = $1", [id])).toBe("member");
    expect(await outcome(as(dana, "update public.access_grants set level = 'viewer' where id = $1 returning id as v", [id]))).toContain("42501");
  });
});
