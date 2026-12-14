/**
 * Seeds Hale & Ortiz LLP, a fictional New York firm of five people and 150 clients, and Northgate Law PLLC, a
 * second firm with no clients yet. The week's story (five clients, their matters, Rachel Lee's inbox) is in
 * story.ts; the other 145 clients come from generate.ts.
 *
 * Running it again adds whatever is missing and changes nothing that is already there. Everything but the
 * accounts and the conflict search is one transaction, so a run that fails leaves no half-seeded firm.
 * Clients are matched by name, so a seeded client renamed in the app is added again on the next run.
 *
 * This is the seed for a local Supabase stack (`pnpm db:seed`). The built-in local database (PGlite, Marrow &
 * Lisle LLP) is seeded by `seedLocalFirm` in src/seed.ts.
 */
import { fold } from "@spector/core";
import type { Queryable, SpectorDb } from "../src/types";
import { generateFirm, newYork, SEED_NOW, type IntakeStage, type SyntheticFirm } from "./generate";
import {
  ACME_PIN,
  CLIENTS,
  emailOf,
  FIRM,
  handMade,
  MATTERS,
  PEOPLE,
  RACHEL,
  SECOND_FIRM,
  STORY_ORGANIZATIONS,
  STORY_PEOPLE,
  STORY_TASKS,
  THREADS,
  type ClientKey,
  type ClientSeed,
  type MatterNumber,
  type MatterSeed,
  type PersonKey,
} from "./story";

/** A person to sign in as: confirmed email, no password yet (they set one at /sign-in/password). */
export interface SeedAccount {
  email: string;
  name: string;
  title: string;
}

/** Finds the person's sign-in account or makes it, and gives its auth user id. */
export type AccountMaker = (person: SeedAccount) => Promise<{ id: string; created: boolean }>;

/**
 * Accounts in a local database (PGlite's stand-in for Supabase Auth, `auth.users`): found by email, or made with
 * a fresh id. Hosted seeding makes them through Supabase Auth instead (scripts/seed.ts).
 */
export function localAccounts(db: SpectorDb): AccountMaker {
  return ({ email, name, title }) =>
    db.asServer(async (q) => {
      const found = await q.query<{ id: string }>("select id from auth.users where email = $1", [email]);
      if (found.rows[0]) return { id: found.rows[0].id, created: false };
      const made = await q.query<{ id: string }>(
        `insert into auth.users (id, email, raw_user_meta_data)
         values (gen_random_uuid(), $1, jsonb_build_object('display_name', $2::text, 'title', $3::text))
         returning id`,
        [email, name, title],
      );
      return { id: made.rows[0]!.id, created: true };
    });
}

export interface SeedResult {
  firmId: string;
  secondFirmId: string;
  /** Auth user ids of Hale & Ortiz's people. */
  people: Record<PersonKey, string>;
  /** What this run added, one line each; empty when everything was already there. */
  added: string[];
}

export { FIRM, PEOPLE, SECOND_FIRM, emailOf };

const GENERATOR_SEED = 20261206;

/** "2026-11-28 09:14" in New York, as an instant. */
function nyTime(local: string): string {
  const [day, time] = local.split(" ");
  const [h, m] = time!.split(":").map(Number);
  return newYork(day!, h! * 60 + m!);
}

function chunks<T>(rows: T[], size = 500): T[][] {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
}

type Row = Record<string, unknown>;

/**
 * Inserts `rows` into `public.<table>` and gives back `returning` for each. Every row names the same columns (a
 * column one row leaves out would be null, not its default); `jsonb_populate_recordset` types each value by the
 * table's own columns, enums and arrays included.
 */
async function insert<R>(q: Queryable, table: string, rows: Row[], returning = "id"): Promise<R[]> {
  if (rows.length === 0) return [];
  const columns = Object.keys(rows[0]!);
  const list = columns.map((c) => `"${c}"`).join(", ");
  const out: R[] = [];
  for (const chunk of chunks(rows)) {
    const r = await q.query<R>(
      `insert into public.${table} (${list})
       select ${list} from jsonb_populate_recordset(null::public.${table}, $1::jsonb)
       returning ${returning}`,
      [JSON.stringify(chunk)],
    );
    out.push(...r.rows);
  }
  return out;
}

/** Seeds both firms. `accounts` makes the sign-in accounts (Supabase Auth's admin API on the stack). */
export async function seedFirms(db: SpectorDb, accounts: AccountMaker): Promise<SeedResult> {
  const added: string[] = [];
  const report = (count: number, what: string) => {
    if (count > 0) added.push(what);
  };

  const people = {} as Record<PersonKey, string>;
  for (const key of Object.keys(PEOPLE) as PersonKey[]) {
    const { name, title } = PEOPLE[key];
    const account = await accounts({ email: emailOf(key), name, title });
    people[key] = account.id;
    report(account.created ? 1 : 0, `${name} <${emailOf(key)}>`);
  }
  const { owner } = SECOND_FIRM;
  const avery = await accounts(owner);
  report(avery.created ? 1 : 0, `${owner.name} <${owner.email}>`);

  const generated = generateFirm(GENERATOR_SEED, SEED_NOW);
  const { firmId, secondFirmId, matters } = await db.asServer(async (q) => {
    const firmId = await ensureFirm(q, FIRM.name, FIRM.timezone, people.rachel, report);
    await ensureMembers(q, firmId, people, report);
    const clients = await seedClients(q, firmId, people, generated, report);
    const matters = await seedMatters(q, firmId, people, clients, generated, report);
    const contacts = await seedContacts(q, firmId, people, clients, generated, report);
    await seedParties(q, firmId, people, matters, contacts, generated, report);
    await seedActivities(q, firmId, people, clients, matters, contacts, generated, report);
    await seedTasks(q, firmId, people, clients, matters, contacts, generated, report);
    await seedMailbox(q, firmId, people, clients, matters, report);
    const secondFirmId = await ensureFirm(q, SECOND_FIRM.name, SECOND_FIRM.timezone, avery.id, report);
    return { firmId, secondFirmId, matters };
  });

  // The conflict search runs as a member and sees what they may see, as it does in the app.
  let searched = 0;
  for (const number of Object.keys(MATTERS) as MatterNumber[]) {
    const m: MatterSeed = MATTERS[number];
    if (!m.search) continue;
    const ran = await db.asMember(people[m.lead], async (q) => {
      const r = await q.query<{ checked: boolean }>(
        "select conflicts_checked_at is not null as checked from public.matters where id = $1",
        [matters.get(number)],
      );
      if (r.rows[0]?.checked) return false;
      await q.query("select public.check_matter_conflicts($1::uuid)", [matters.get(number)]);
      return true;
    });
    if (ran) searched += 1;
  }
  report(searched, `${searched} conflict ${searched === 1 ? "search" : "searches"}`);

  return { firmId, secondFirmId, people, added };
}

type Report = (count: number, what: string) => void;

/** The firm `name` that `owner` created, created now if it isn't there. The owner trigger makes them its owner. */
async function ensureFirm(q: Queryable, name: string, timezone: string, owner: string, report: Report): Promise<string> {
  const found = await q.query<{ id: string }>(
    "select id from public.workspaces where kind = 'org' and name = $1 and created_by = $2",
    [name, owner],
  );
  if (found.rows[0]) return found.rows[0].id;
  const made = await q.query<{ id: string }>(
    "insert into public.workspaces (kind, name, timezone, created_by) values ('org', $1, $2, $3) returning id",
    [name, timezone, owner],
  );
  report(1, `the firm ${name}`);
  return made.rows[0]!.id;
}

async function ensureMembers(q: Queryable, firmId: string, people: Record<PersonKey, string>, report: Report): Promise<void> {
  const r = await q.query<{ user_id: string }>("select user_id from public.workspace_members where workspace_id = $1", [firmId]);
  const members = new Set(r.rows.map((m) => m.user_id));
  const missing = (Object.keys(PEOPLE) as PersonKey[]).filter((key) => !members.has(people[key]));
  await insert(
    q,
    "workspace_members",
    missing.map((key) => ({ workspace_id: firmId, user_id: people[key], role: PEOPLE[key].role })),
    "user_id",
  );
  report(missing.length, `${missing.map((key) => PEOPLE[key].name).join(", ")} to the firm`);
}

async function idsBy(q: Queryable, sql: string, firmId: string): Promise<Map<string, string>> {
  const r = await q.query<{ key: string; id: string }>(sql, [firmId]);
  return new Map(r.rows.map((row) => [row.key, row.id]));
}

async function seedClients(
  q: Queryable,
  firmId: string,
  people: Record<PersonKey, string>,
  generated: SyntheticFirm,
  report: Report,
): Promise<Map<string, string>> {
  const ids = await idsBy(q, "select name as key, id from public.clients where workspace_id = $1", firmId);
  const rows: Row[] = [];
  for (const key of Object.keys(CLIENTS) as ClientKey[]) {
    const c: ClientSeed = CLIENTS[key];
    if (ids.has(c.name)) continue;
    rows.push({
      workspace_id: firmId,
      kind: c.kind,
      name: c.name,
      email: c.email,
      phone: c.phone,
      status: c.status,
      responsible_id: people[c.responsible],
      originating_id: people[c.originating],
      practice_area: c.practice,
      domain: c.domain,
      industry: c.industry,
      address: c.address,
      source: c.source,
      ai_consent: c.aiConsent,
      client_since: c.clientSince,
      created_by: people.rachel,
      created_at: nyTime(`${handMade(key).createdOn} 10:00`),
    });
  }
  for (const c of generated.clients) {
    if (ids.has(c.name)) continue;
    rows.push({
      workspace_id: firmId,
      kind: c.kind,
      name: c.name,
      email: c.email,
      phone: c.phone,
      status: c.status,
      responsible_id: people[c.responsible],
      originating_id: people[c.originating],
      practice_area: c.practiceArea,
      domain: c.domain,
      industry: c.industry,
      address: c.address,
      source: c.source,
      ai_consent: c.aiConsent,
      client_since: c.clientSince,
      created_by: people[c.originating],
      created_at: c.createdAt,
    });
  }
  for (const c of await insert<{ id: string; name: string }>(q, "clients", rows, "id, name")) ids.set(c.name, c.id);
  report(rows.length, `${rows.length} clients`);
  return ids;
}

interface Placed {
  status: MatterSeed["status"];
  practice: string;
  intakeStage: IntakeStage;
  workStage: string | null;
  enteredDaysAgo: number;
  conflicts: MatterSeed["conflicts"];
  engagement: MatterSeed["engagement"];
  feeTerms: MatterSeed["feeTerms"];
  jurisdiction: string | null;
  originating: PersonKey;
  opened: string;
  search?: true;
}

async function seedMatters(
  q: Queryable,
  firmId: string,
  people: Record<PersonKey, string>,
  clients: Map<string, string>,
  generated: SyntheticFirm,
  report: Report,
): Promise<Map<string, string>> {
  const ids = await idsBy(q, "select number as key, id from public.matters where workspace_id = $1", firmId);
  // Each matter's place in the firm's pipelines, by stage name. The seed writes it through the columns, with the
  // day it entered its stage; the database keeps status and the dates in step.
  const stages = await q.query<{ id: string; name: string; kind: string; practice_area: string | null }>(
    `select s.id, s.name, p.kind::text as kind, p.practice_area
     from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id
     where s.workspace_id = $1`,
    [firmId],
  );
  const intakeStages = new Map(stages.rows.filter((s) => s.kind === "intake").map((s) => [s.name, s.id]));
  const workStages = new Map(
    stages.rows.filter((s) => s.kind === "work").map((s) => [`${fold(s.practice_area ?? "")}|${fold(s.name)}`, s.id]),
  );
  const stageOf = (found: string | undefined, what: string) => {
    if (!found) throw new Error(`The firm's pipelines have no stage "${what}". Check the stage names in generate.ts and story.ts.`);
    return found;
  };
  // The seed's now is 9:00 AM on Sunday, December 6; a matter moves at 10:00 AM on the day it moves.
  const today = SEED_NOW.toISOString().slice(0, 10);
  const daysBefore = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  const place = (m: Placed) => {
    const enteredAt = nyTime(`${daysBefore(m.enteredDaysAgo)} 10:00`);
    const openedAt = nyTime(`${m.opened} 09:00`);
    return {
      intake_stage_id: stageOf(intakeStages.get(m.intakeStage), m.intakeStage),
      // An open matter entered Open the day it opened, and its work stage since; a closed one entered Closed the day it closed.
      intake_entered_at: m.status === "open" ? openedAt : enteredAt,
      work_stage_id:
        m.status === "open"
          ? stageOf(workStages.get(`${fold(m.practice)}|${fold(m.workStage ?? "")}`), `${m.practice}: ${m.workStage}`)
          : null,
      work_entered_at: m.status === "open" ? enteredAt : null,
      conflicts_status: m.conflicts,
      // A search ran when the matter came in, or when it entered Conflicts. A matter the seed searches has none yet.
      conflicts_checked_at: m.search || m.conflicts === "not_started" ? null : m.status === "intake" ? enteredAt : openedAt,
      engagement_status: m.engagement,
      fee_terms: m.feeTerms,
      jurisdiction: m.jurisdiction,
      originating_id: people[m.originating],
    };
  };
  const rows: Row[] = [];
  for (const number of Object.keys(MATTERS) as MatterNumber[]) {
    if (ids.has(number)) continue;
    const m: MatterSeed = MATTERS[number];
    rows.push({
      workspace_id: firmId,
      client_id: clients.get(CLIENTS[m.client].name)!,
      number,
      name: m.name,
      practice_area: m.practice,
      status: m.status,
      // A small firm: every matter is open to everyone at it.
      access: "open",
      ...place(m),
      lead_id: people[m.lead],
      opened_on: m.opened,
      closed_on: null,
      created_by: people[m.lead],
      created_at: nyTime(`${m.opened} 09:00`),
    });
  }
  for (const m of generated.matters) {
    if (ids.has(m.number)) continue;
    rows.push({
      workspace_id: firmId,
      client_id: clients.get(m.client)!,
      number: m.number,
      name: m.name,
      practice_area: m.practiceArea,
      status: m.status,
      access: "open",
      ...place({ ...m, practice: m.practiceArea, opened: m.openedOn }),
      lead_id: people[m.lead],
      opened_on: m.openedOn,
      closed_on: m.closedOn,
      created_by: people[m.lead],
      created_at: nyTime(`${m.openedOn} 09:00`),
    });
  }
  for (const m of await insert<{ id: string; number: string }>(q, "matters", rows, "id, number")) ids.set(m.number, m.id);
  report(rows.length, `${rows.length} matters`);
  return ids;
}

/** Contacts and the parties to matters, keyed by full name (unique in the seeded firm). */
async function seedContacts(
  q: Queryable,
  firmId: string,
  people: Record<PersonKey, string>,
  clients: Map<string, string>,
  generated: SyntheticFirm,
  report: Report,
): Promise<Map<string, string>> {
  const ids = await idsBy(
    q,
    "select btrim(first_name || ' ' || coalesce(last_name, '')) as key, id from public.people where workspace_id = $1",
    firmId,
  );
  const rows: Row[] = [];
  for (const p of STORY_PEOPLE) {
    if (ids.has(`${p.first} ${p.last}`)) continue;
    rows.push({
      workspace_id: firmId,
      first_name: p.first,
      last_name: p.last,
      email: p.email,
      phone: p.phone ?? null,
      title: p.title,
      company: p.company ?? null,
      client_id: p.client ? clients.get(CLIENTS[p.client].name)! : null,
      client_roles: p.roles ?? [],
      created_by: people.rachel,
      // With their client, or when their matter opened.
      created_at: p.client ? nyTime(`${handMade(p.client).createdOn} 10:00`) : nyTime(`${MATTERS[p.party!.matter].opened} 09:30`),
    });
  }
  for (const p of generated.people) {
    if (ids.has(p.key)) continue;
    rows.push({
      workspace_id: firmId,
      first_name: p.firstName,
      last_name: p.lastName,
      email: p.email,
      phone: p.phone,
      title: p.title,
      company: p.company,
      client_id: p.client ? clients.get(p.client)! : null,
      client_roles: p.roles,
      // Daniel keeps the contacts up to date.
      created_by: people.daniel,
      created_at: p.createdAt,
    });
  }
  const made = await insert<{ id: string; key: string }>(
    q,
    "people",
    rows,
    "id, btrim(first_name || ' ' || coalesce(last_name, '')) as key",
  );
  for (const p of made) ids.set(p.key, p.id);
  report(rows.length, `${rows.length} contacts and parties`);
  return ids;
}

/** The parties to each matter that has none yet. */
async function seedParties(
  q: Queryable,
  firmId: string,
  people: Record<PersonKey, string>,
  matters: Map<string, string>,
  contacts: Map<string, string>,
  generated: SyntheticFirm,
  report: Report,
): Promise<void> {
  const r = await q.query<{ matter_id: string }>("select distinct matter_id from public.matter_parties where workspace_id = $1", [firmId]);
  const withParties = new Set(r.rows.map((p) => p.matter_id));
  const rows: Row[] = [];
  const add = (matter: string, role: string, person: string | null, organization: string | null) => {
    const matterId = matters.get(matter)!;
    if (withParties.has(matterId)) return;
    rows.push({
      workspace_id: firmId,
      matter_id: matterId,
      role,
      person_id: person ? contacts.get(person)! : null,
      organization,
      created_by: people.daniel,
    });
  };
  for (const p of STORY_PEOPLE) if (p.party) add(p.party.matter, p.party.role, `${p.first} ${p.last}`, null);
  for (const o of STORY_ORGANIZATIONS) add(o.matter, o.role, null, o.name);
  for (const p of generated.parties) add(p.matter, p.role, p.person, p.organization);
  await insert(q, "matter_parties", rows);
  report(rows.length, `${rows.length} parties to matters`);
}

/** Calls, meetings and notes, for each client with none yet, and each client's pinned note. */
async function seedActivities(
  q: Queryable,
  firmId: string,
  people: Record<PersonKey, string>,
  clients: Map<string, string>,
  matters: Map<string, string>,
  contacts: Map<string, string>,
  generated: SyntheticFirm,
  report: Report,
): Promise<void> {
  const r = await q.query<{ client_id: string }>("select distinct client_id from public.activities where workspace_id = $1", [firmId]);
  const withActivity = new Set(r.rows.map((a) => a.client_id));
  const rows: Row[] = [];
  const pinned: Row[] = [];
  const acme = clients.get(CLIENTS.acme.name)!;
  const base = { matter_id: null, person_id: null, title: null, direction: null, outcome: null, duration_minutes: null };
  if (!withActivity.has(acme)) {
    const at = nyTime(ACME_PIN.at);
    pinned.push({ workspace_id: firmId, kind: "note", client_id: acme, occurred_at: at, ...base, body: ACME_PIN.body, created_by: people.rachel, created_at: at });
  }
  for (const a of generated.activities) {
    const clientId = clients.get(a.client)!;
    if (withActivity.has(clientId)) continue;
    (a.pinned ? pinned : rows).push({
      workspace_id: firmId,
      kind: a.kind,
      client_id: clientId,
      occurred_at: a.occurredAt,
      matter_id: a.matter ? matters.get(a.matter)! : null,
      person_id: a.person ? contacts.get(a.person)! : null,
      title: a.title,
      direction: a.direction,
      outcome: a.outcome,
      duration_minutes: a.durationMinutes,
      body: a.body,
      created_by: people[a.by],
      created_at: a.occurredAt,
    });
  }
  await insert(q, "activities", rows);
  // A pinned note goes in on its own, so its pin names it.
  for (const note of pinned) {
    const [made] = await insert<{ id: string }>(q, "activities", [note]);
    await q.query(
      "insert into public.record_pins (workspace_id, object, record_id, activity_id, pinned_by, pinned_at) values ($1, 'client', $2, $3, $4, $5)",
      [firmId, note.client_id, made!.id, note.created_by, note.occurred_at],
    );
  }
  report(rows.length + pinned.length, `${rows.length + pinned.length} calls, meetings and notes`);
}

/** Tasks, for each client with none yet. */
async function seedTasks(
  q: Queryable,
  firmId: string,
  people: Record<PersonKey, string>,
  clients: Map<string, string>,
  matters: Map<string, string>,
  contacts: Map<string, string>,
  generated: SyntheticFirm,
  report: Report,
): Promise<void> {
  const r = await q.query<{ client_id: string }>("select distinct client_id from public.tasks where workspace_id = $1", [firmId]);
  const withTasks = new Set(r.rows.map((t) => t.client_id));
  const rows: Row[] = [];
  for (const t of STORY_TASKS) {
    const clientId = clients.get(CLIENTS[t.client].name)!;
    if (withTasks.has(clientId)) continue;
    rows.push({
      workspace_id: firmId,
      title: t.title,
      client_id: clientId,
      matter_id: matters.get(t.matter)!,
      person_id: null,
      due_at: nyTime(t.due),
      completed_at: null,
      completed_by: null,
      assignee_id: people[t.assignee],
      created_by: people[MATTERS[t.matter].lead],
      created_at: nyTime(t.created),
    });
  }
  for (const t of generated.tasks) {
    const clientId = clients.get(t.client)!;
    if (withTasks.has(clientId)) continue;
    rows.push({
      workspace_id: firmId,
      title: t.title,
      client_id: clientId,
      matter_id: t.matter ? matters.get(t.matter)! : null,
      person_id: t.person ? contacts.get(t.person)! : null,
      due_at: t.dueAt,
      completed_at: t.completedAt,
      completed_by: t.completedAt ? people[t.assignee] : null,
      assignee_id: people[t.assignee],
      created_by: people[t.by],
      created_at: t.createdAt,
    });
  }
  await insert(q, "tasks", rows);
  report(rows.length, `${rows.length} tasks`);
}

/** Rachel Lee's mailbox and its threads, each thread's messages once. */
async function seedMailbox(
  q: Queryable,
  firmId: string,
  people: Record<PersonKey, string>,
  clients: Map<string, string>,
  matters: Map<string, string>,
  report: Report,
): Promise<void> {
  const found = await q.query<{ id: string }>("select id from public.mailboxes where workspace_id = $1 and address = $2", [firmId, RACHEL]);
  let mailboxId = found.rows[0]?.id;
  if (!mailboxId) {
    const made = await q.query<{ id: string }>(
      "insert into public.mailboxes (workspace_id, owner_id, address, provider) values ($1, $2, $3, 'synthetic') returning id",
      [firmId, people.rachel, RACHEL],
    );
    mailboxId = made.rows[0]!.id;
    report(1, `the mailbox ${RACHEL}`);
  }

  const threads = await q.query<{ id: string; subject: string; messages: number }>(
    `select t.id, t.subject, (select count(*) from public.mail_messages m where m.thread_id = t.id)::int as messages
     from public.mail_threads t where t.mailbox_id = $1`,
    [mailboxId],
  );
  const known = new Map(threads.rows.map((t) => [t.subject, t]));
  let newThreads = 0;
  for (const thread of THREADS) {
    let threadId = known.get(thread.subject)?.id;
    if (!threadId) {
      const [made] = await insert<{ id: string }>(q, "mail_threads", [
        {
          mailbox_id: mailboxId,
          workspace_id: firmId,
          subject: thread.subject,
          // Filing to a matter files to its client too (a trigger fills client_id in).
          matter_id: thread.filed && "matter" in thread.filed ? matters.get(thread.filed.matter)! : null,
          client_id: thread.filed && "client" in thread.filed ? clients.get(CLIENTS[thread.filed.client].name)! : null,
          last_message_at: thread.messages.map((m) => nyTime(m.at)).sort().at(-1)!,
        },
      ]);
      threadId = made!.id;
      newThreads += 1;
    } else if (known.get(thread.subject)!.messages > 0) {
      continue;
    }
    await insert(
      q,
      "mail_messages",
      thread.messages.map((m) => {
        const sender = typeof m.from === "string" ? { name: PEOPLE[m.from].name, address: emailOf(m.from) } : m.from;
        return {
          thread_id: threadId,
          workspace_id: firmId,
          direction: m.from === "rachel" ? "outbound" : "inbound",
          from_name: sender.name,
          from_address: sender.address,
          to_addresses: m.to,
          cc_addresses: m.cc ?? [],
          sent_at: nyTime(m.at),
          body_text: m.body,
        };
      }),
    );
  }
  report(newThreads, `${newThreads} email threads`);
}
