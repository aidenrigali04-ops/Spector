/**
 * Seeds the local stack with Hale & Ortiz LLP, a fictional New York firm of five people and 150
 * clients, and Northgate Law PLLC, a second firm with no clients yet. Five clients, their matters
 * and Rachel Lee's mailbox are written out by hand below and tell one week's story; the other 145
 * come from generate.ts. Everyone and everything here is made up, every email address is on a
 * reserved `.example` domain and every phone number is in 555-0100 to 555-0199.
 *
 *   pnpm db:reset && pnpm db:seed
 *
 * Running it again adds whatever is missing and changes nothing that is already there, so a seed
 * that stopped halfway can simply be run again. It refuses to run against anything but the local
 * stack: it creates users with the server's key.
 */
import { fold } from "@specter/core";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database, TablesInsert } from "../src/database.types";
import { generateFirm, HAND_MADE, newYork, SEED_NOW, type IntakeStage, type MemberKey, type SyntheticFirm } from "./generate";

type Db = SupabaseClient<Database>;
type Enums = Database["public"]["Enums"];

const FIRM = { name: "Hale & Ortiz LLP", timezone: "America/New_York" };
const DOMAIN = "haleortiz.example";

/** A firm on its first day: one owner, no clients. */
const SECOND_FIRM = {
  name: "Northgate Law PLLC",
  timezone: "America/Chicago",
  owner: { name: "Avery Chen", title: "Managing partner", email: "avery.chen@northgatelaw.example" },
};

const PEOPLE = {
  rachel: { name: "Rachel Lee", title: "Partner", role: "owner" },
  marcus: { name: "Marcus Ortiz", title: "Partner", role: "admin" },
  priya: { name: "Priya Shah", title: "Associate", role: "attorney" },
  daniel: { name: "Daniel Kim", title: "Paralegal", role: "paralegal" },
  sofia: { name: "Sofia Alvarez", title: "Billing coordinator", role: "billing" },
} satisfies Record<MemberKey, { name: string; title: string; role: Enums["member_role"] }>;
type PersonKey = keyof typeof PEOPLE;

const emailOf = (key: PersonKey) => `${PEOPLE[key].name.toLowerCase().replace(" ", ".")}@${DOMAIN}`;

interface ClientSeed {
  kind: Enums["client_kind"];
  name: string;
  email: string;
  phone: string;
  status: Enums["client_status"];
  responsible: PersonKey;
  originating: PersonKey;
  practice: string;
  domain: string | null;
  industry: string | null;
  address: string | null;
  source: string;
  aiConsent: boolean | null;
  /** The day they became a client. Their client number and the day they first came to the firm are in HAND_MADE. */
  clientSince: string | null;
}

/** Client numbers follow the order the firm took them on: Acme first, Lopez last. */
const CLIENTS = {
  acme: {
    kind: "organization",
    name: "Acme Corp",
    email: "jordan.park@acme.example",
    phone: "(212) 555-0142",
    status: "client",
    responsible: "rachel",
    originating: "marcus",
    practice: "Commercial",
    domain: "acme.example",
    industry: "Manufacturing",
    address: "1200 Foundry Street, Long Island City, NY 11101",
    source: "Attorney referral",
    aiConsent: true,
    clientSince: "2021-03-15",
  },
  smith: {
    kind: "organization",
    name: "Smith Dental Group PLLC",
    email: "alan@smithdental.example",
    phone: "(718) 555-0123",
    status: "client",
    responsible: "rachel",
    originating: "rachel",
    practice: "Litigation",
    domain: "smithdental.example",
    industry: "Healthcare",
    address: "88 Juniper Street, Brooklyn, NY 11215",
    source: "Client referral",
    aiConsent: null,
    clientSince: "2023-05-08",
  },
  greer: {
    kind: "person",
    name: "Helen Greer",
    email: "hgreer@mail.example",
    phone: "(914) 555-0131",
    status: "client",
    responsible: "priya",
    originating: "rachel",
    practice: "Trusts & estates",
    domain: null,
    industry: null,
    address: "17 Orchard Way, White Plains, NY 10601",
    source: "Client referral",
    aiConsent: true,
    clientSince: "2024-06-12",
  },
  orbit: {
    kind: "organization",
    name: "Orbit Robotics Inc.",
    email: "sana@orbit.example",
    phone: "(415) 555-0167",
    status: "client",
    responsible: "marcus",
    originating: "marcus",
    practice: "Corporate",
    domain: "orbit.example",
    industry: "Technology",
    address: null,
    source: "Event",
    aiConsent: true,
    clientSince: "2025-02-10",
  },
  lopez: {
    kind: "person",
    name: "Maria Lopez",
    email: "maria.lopez@mail.example",
    phone: "(917) 555-0186",
    status: "lead",
    responsible: "rachel",
    originating: "rachel",
    practice: "Employment",
    domain: null,
    industry: null,
    address: null,
    source: "Website",
    aiConsent: null,
    clientSince: null,
  },
} satisfies Record<string, ClientSeed>;
type ClientKey = keyof typeof CLIENTS;

/** Where the hand-made clients sit in the firm's numbering, from generate.ts. */
function handMade(key: ClientKey): (typeof HAND_MADE)[number] {
  const found = HAND_MADE.find((h) => h.name === CLIENTS[key].name);
  if (!found) throw new SeedError(`${CLIENTS[key].name} is missing from HAND_MADE in generate.ts.`);
  return found;
}

interface MatterSeed {
  client: ClientKey;
  name: string;
  practice: string;
  status: Enums["matter_status"];
  intakeStage: IntakeStage;
  /** Its stage in its practice area's pipeline, once open. */
  workStage: string | null;
  /** Days before the seed's now that it entered the stage it's in. */
  enteredDaysAgo: number;
  conflicts: Enums["conflicts_status"];
  engagement: Enums["engagement_status"];
  feeTerms: Enums["fee_terms"] | null;
  jurisdiction: string | null;
  lead: PersonKey;
  originating: PersonKey;
  opened: string;
  /** The seed runs its conflict search, so its hits are the search's own. */
  search?: true;
}

/** Matter numbers start with the client's number. */
const MATTERS = {
  "1001.009": {
    client: "acme",
    name: "Office lease renewal",
    practice: "Real estate",
    status: "open",
    intakeStage: "Open",
    workStage: "Negotiating",
    enteredDaysAgo: 13,
    conflicts: "cleared",
    engagement: "signed",
    feeTerms: "hourly",
    jurisdiction: "New York",
    lead: "marcus",
    originating: "marcus",
    opened: "2026-10-06",
  },
  "1001.014": {
    client: "acme",
    name: "Vendor NDA",
    practice: "Commercial",
    status: "open",
    intakeStage: "Open",
    workStage: "Drafting",
    enteredDaysAgo: 6,
    conflicts: "cleared",
    engagement: "signed",
    feeTerms: "flat_fee",
    jurisdiction: "New York",
    lead: "rachel",
    originating: "marcus",
    opened: "2026-11-30",
  },
  "1030.003": {
    client: "smith",
    name: "Smith v. Jones",
    practice: "Litigation",
    status: "open",
    intakeStage: "Open",
    workStage: "Motion practice",
    enteredDaysAgo: 20,
    conflicts: "cleared",
    engagement: "signed",
    feeTerms: "hourly",
    jurisdiction: "New York",
    lead: "rachel",
    originating: "rachel",
    opened: "2026-08-17",
  },
  "1059.001": {
    client: "greer",
    name: "Estate plan",
    practice: "Trusts & estates",
    status: "open",
    intakeStage: "Open",
    workStage: "Signing",
    enteredDaysAgo: 5,
    conflicts: "cleared",
    engagement: "signed",
    feeTerms: "flat_fee",
    jurisdiction: "New York",
    lead: "priya",
    originating: "rachel",
    opened: "2026-11-02",
  },
  "1080.002": {
    client: "orbit",
    name: "Series A financing",
    practice: "Corporate",
    status: "open",
    intakeStage: "Open",
    workStage: "Diligence",
    enteredDaysAgo: 25,
    conflicts: "cleared",
    engagement: "signed",
    feeTerms: "hourly",
    jurisdiction: "Delaware",
    lead: "marcus",
    originating: "marcus",
    opened: "2026-10-20",
  },
  "1150.001": {
    client: "lopez",
    name: "Employment claim",
    practice: "Employment",
    status: "intake",
    // In Conflicts since the day she came in, with the search's one name to look at: her employer.
    intakeStage: "Conflicts",
    workStage: null,
    enteredDaysAgo: 1,
    conflicts: "in_review",
    engagement: "not_sent",
    feeTerms: "contingency",
    jurisdiction: "New York",
    lead: "rachel",
    originating: "rachel",
    opened: "2026-12-05",
    search: true,
  },
} satisfies Record<string, MatterSeed>;
type MatterNumber = keyof typeof MATTERS;

interface PersonSeed {
  first: string;
  last: string;
  title: string | null;
  company?: string;
  email: string | null;
  phone?: string;
  client?: ClientKey;
  roles?: ("billing_contact" | "decision_maker" | "primary_contact")[];
  /** A matter they're a party to, and how. */
  party?: { matter: MatterNumber; role: Enums["party_role"] };
}

/** The people in the week's story: client contacts, and who's on the other side. */
const STORY_PEOPLE: PersonSeed[] = [
  { first: "Jordan", last: "Park", title: "General counsel", email: "jordan.park@acme.example", phone: "(212) 555-0144", client: "acme", roles: ["primary_contact", "billing_contact"] },
  { first: "Sam", last: "Ito", title: "Facilities manager", email: "sam.ito@acme.example", client: "acme", roles: [] },
  { first: "Alan", last: "Smith", title: "Managing dentist", email: "alan@smithdental.example", client: "smith", roles: ["primary_contact", "decision_maker"] },
  { first: "Sana", last: "Qureshi", title: "Chief operating officer", email: "sana@orbit.example", client: "orbit", roles: ["primary_contact", "decision_maker"] },
  { first: "Kara", last: "Whitman", title: "Partner", company: "Whitman Law PLLC", email: "kwhitman@whitmanlaw.example", party: { matter: "1030.003", role: "opposing_counsel" } },
  { first: "Evan", last: "Brooks", title: "Partner", company: "Brooks Mercer LLP", email: "ebrooks@brooksmercer.example", party: { matter: "1001.009", role: "opposing_counsel" } },
  { first: "Robert", last: "Jones", title: "Dentist", email: null, party: { matter: "1030.003", role: "adverse_party" } },
];

/** Companies on the other side of the week's deals. */
const STORY_ORGANIZATIONS: { name: string; matter: MatterNumber; role: Enums["party_role"] }[] = [
  { name: "Northwind Logistics", matter: "1001.014", role: "related_party" },
  { name: "400 Harbor Street Owner LLC", matter: "1001.009", role: "related_party" },
  // Maria Lopez's employer. The firm once represented Oakhurst Logistics LLC: the conflict search finds it.
  { name: "Oakhurst Fulfillment LLC", matter: "1150.001", role: "adverse_party" },
];

/** What's on the firm's plate in the week's story. The NDA draft was promised for Friday. */
const STORY_TASKS: { client: ClientKey; matter: MatterNumber; title: string; assignee: PersonKey; due: string; created: string }[] = [
  { client: "acme", matter: "1001.014", title: "Send Jordan the Northwind NDA draft", assignee: "rachel", due: "2026-12-04 17:00", created: "2026-11-30 08:45" },
  { client: "acme", matter: "1001.009", title: "Review the HVAC clause in the landlord's counter", assignee: "rachel", due: "2026-12-09 17:00", created: "2026-12-02 17:35" },
  { client: "smith", matter: "1030.003", title: "Get Dr. Smith's signed declaration", assignee: "daniel", due: "2026-12-08 17:00", created: "2026-12-04 15:25" },
  { client: "orbit", matter: "1080.002", title: "Confirm the two missing contracts are in the data room", assignee: "marcus", due: "2026-12-09 12:00", created: "2026-12-04 10:30" },
  { client: "greer", matter: "1059.001", title: "Prepare the signing binder for December 18", assignee: "priya", due: "2026-12-16 17:00", created: "2026-12-01 16:10" },
  { client: "lopez", matter: "1150.001", title: "Run the conflict check", assignee: "daniel", due: "2026-12-07 12:00", created: "2026-12-05 20:00" },
  { client: "lopez", matter: "1150.001", title: "Call Maria Lopez about her timeline", assignee: "rachel", due: "2026-12-08 17:00", created: "2026-12-05 20:05" },
];

/** The note at the top of Acme's timeline. */
const ACME_PIN = {
  at: "2026-11-20 13:30",
  body: "Jordan prefers email. Invoices go to accounts@acme.example, with the matter number in the subject line.",
};

interface MessageSeed {
  /** A colleague's key, or an outside sender. Rachel's own messages are the outbound ones. */
  from: PersonKey | { name: string; address: string };
  to: string[];
  cc?: string[];
  /** New York time. Every date here falls in standard time (UTC-5). */
  at: string;
  body: string;
}

interface ThreadSeed {
  subject: string;
  /** Filed to a matter (and so its client), to a client only, or not filed yet. */
  filed: { matter: MatterNumber } | { client: ClientKey } | null;
  messages: MessageSeed[];
}

const RACHEL = emailOf("rachel");

/** Rachel Lee's inbox in the week before December 7, 2026: mostly filed, two waiting to be. */
const THREADS: ThreadSeed[] = [
  {
    subject: "Northwind kickoff: NDA first",
    filed: { matter: "1001.014" },
    messages: [
      {
        from: { name: "Jordan Park", address: "jordan.park@acme.example" },
        to: [RACHEL],
        at: "2026-11-28 09:14",
        body: "Hi Rachel,\n\nWe're bringing on Northwind Logistics for warehousing and last-mile delivery across the Northeast. Can we get a mutual NDA in place before the Dec 9 kickoff? Two years should do it.\n\nDana Whitfield, their VP of Operations, will sign for them.\n\nThanks,\nJordan",
      },
      {
        from: "rachel",
        to: ["jordan.park@acme.example"],
        at: "2026-11-30 08:41",
        body: "Hi Jordan,\n\nHappy to. You'll have a draft by Friday.\n\nBest,\nRachel",
      },
    ],
  },
  {
    subject: "Intake form and timeline",
    filed: { matter: "1150.001" },
    messages: [
      {
        from: { name: "Maria Lopez", address: "maria.lopez@mail.example" },
        to: [RACHEL],
        at: "2026-12-05 19:22",
        body: "Hi Ms. Lee,\n\nAttached is the intake form. I also wrote out a timeline, starting with when I raised the overtime problem with my manager in August.\n\nI can talk any day next week after 3.\n\nThank you,\nMaria Lopez",
      },
    ],
  },
  {
    subject: "400 Harbor Street lease: landlord's counter",
    filed: { matter: "1001.009" },
    messages: [
      {
        from: { name: "Evan Brooks", address: "ebrooks@brooksmercer.example" },
        to: [emailOf("marcus")],
        cc: [RACHEL],
        at: "2026-12-02 16:05",
        body: "Marcus,\n\nAttached is the landlord's counter, rev 2. They accept the five-year term but are holding at 3.5% annual escalations, and they want the tenant to carry HVAC replacement.\n\nHappy to get on a call this week.\n\nEvan",
      },
      {
        from: "marcus",
        to: [RACHEL],
        at: "2026-12-02 17:30",
        body: "Rachel, could you look at the HVAC clause before I respond? Our counter is due the 15th.\n\nMarcus",
      },
    ],
  },
  {
    subject: "Smith v. Jones",
    filed: null,
    messages: [
      {
        from: { name: "Kara Whitman", address: "kwhitman@whitmanlaw.example" },
        to: [RACHEL],
        at: "2026-12-03 11:48",
        body: "Rachel,\n\nFollowing up on our call. Dr. Jones won't agree to stay outside the 15-mile radius while the motion is pending. If your client still means to seek a preliminary injunction, send me your proposed briefing schedule.\n\nKara Whitman",
      },
    ],
  },
  {
    subject: "Data room: two contracts missing",
    filed: { matter: "1080.002" },
    messages: [
      {
        from: { name: "Sana Qureshi", address: "sana@orbit.example" },
        to: [emailOf("marcus")],
        cc: [RACHEL],
        at: "2026-12-04 10:15",
        body: "Marcus, Rachel,\n\nThe lead investor's counsel noticed that the supply agreement with our motor vendor and the 2024 office sublease aren't in the data room. I'll upload both today. Does anything else need to go in before it closes on the 10th?\n\nSana",
      },
    ],
  },
  {
    subject: "Exhibits for the Jones opposition",
    filed: { matter: "1030.003" },
    messages: [
      {
        from: "daniel",
        to: [RACHEL],
        at: "2026-12-04 15:20",
        body: "Rachel,\n\nExhibits A through F are in the matter folder. Exhibit D, the 2022 employment agreement, is the signed copy from the client. I'm still waiting on Dr. Smith's declaration; his office says they'll have it signed by Tuesday.\n\nDaniel",
      },
    ],
  },
  {
    subject: "New inquiry: security deposit dispute",
    filed: null,
    messages: [
      {
        from: { name: "Tom Becker", address: "tbecker@mail.example" },
        to: [RACHEL],
        at: "2026-12-04 21:40",
        body: "Hello,\n\nHelen Greer suggested I contact you. My landlord is keeping my $18,000 security deposit after I moved my bakery out in October. Do you take cases like this? I'm free by phone most mornings.\n\nTom Becker",
      },
    ],
  },
  {
    subject: "Signing on the 18th",
    filed: { matter: "1059.001" },
    messages: [
      {
        from: { name: "Helen Greer", address: "hgreer@mail.example" },
        to: [emailOf("priya")],
        cc: [RACHEL],
        at: "2026-12-01 14:30",
        body: "Hi Priya,\n\nThe 18th at 10 works for me. My daughter will drive me in. Should I bring the deed to the house, or just the account statements?\n\nHelen",
      },
      {
        from: "priya",
        to: ["hgreer@mail.example"],
        cc: [RACHEL],
        at: "2026-12-01 16:02",
        body: "Hi Helen,\n\nJust the statements and a photo ID. We already have a copy of the deed. See you on the 18th.\n\nPriya",
      },
    ],
  },
  {
    subject: "Where to send Acme invoices",
    filed: { client: "acme" },
    messages: [
      {
        from: { name: "Acme Accounts Payable", address: "accounts@acme.example" },
        to: [RACHEL],
        cc: [emailOf("sofia")],
        at: "2026-11-20 13:10",
        body: "Hello,\n\nFrom now on, please send invoices for every Acme matter to accounts@acme.example, with the matter number in the subject line.\n\nThank you,\nAcme Accounts Payable",
      },
    ],
  },
];

// ───────────────────────────── running it ─────────────────────────────

class SeedError extends Error {}

/** The rows a query returned, or a SeedError that says what the seed was doing. */
function must<R extends { data: unknown; error: { message: string } | null }>(
  result: R,
  what: string,
): NonNullable<R["data"]> {
  if (result.error) throw new SeedError(`Could not ${what}: ${result.error.message}`);
  if (result.data == null) throw new SeedError(`Could not ${what}: nothing came back`);
  return result.data as NonNullable<R["data"]>;
}

/** Every row a query matches. The API hands back at most a thousand at a time. */
async function every<T>(
  what: string,
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const batch = must(await page(from, from + 999), what);
    rows.push(...batch);
    if (batch.length < 1000) return rows;
  }
}

/** Splits big inserts so no single request carries thousands of rows. */
function chunks<T>(rows: T[], size = 500): T[][] {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
}

/** "2026-11-28 09:14" in New York, as an instant. */
const nyTime = (local: string) => {
  const [day, time] = local.split(" ");
  const [h, m] = time!.split(":").map(Number);
  return newYork(day!, h! * 60 + m!);
};

/** How many rows this run added, so a second run can say it added none. */
let added = 0;
function report(count: number, what: string) {
  if (count === 0) return;
  added += count;
  console.log(`  added ${what}`);
}

function connect(): Db {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new SeedError(
      "Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in apps/web/.env.local. `supabase status` shows both.",
    );
  }
  const host = new URL(url).hostname;
  if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) {
    throw new SeedError(`The seed only runs against the local stack, not ${host}.`);
  }
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function listUsers(db: Db): Promise<Map<string, string>> {
  const existing = new Map<string, string>();
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new SeedError(`Could not list users: ${error.message}`);
    for (const u of data.users) if (u.email) existing.set(u.email.toLowerCase(), u.id);
    if (data.users.length < 1000) break;
  }
  return existing;
}

/** A confirmed email and no password: they sign in with an emailed code, then an authenticator app. */
async function ensureUser(db: Db, users: Map<string, string>, email: string, name: string, title: string): Promise<string> {
  const found = users.get(email);
  if (found) return found;
  const { data, error } = await db.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { display_name: name, title },
  });
  if (error) throw new SeedError(`Could not add ${name}: ${error.message}`);
  users.set(email, data.user.id);
  report(1, `${name} <${email}>`);
  return data.user.id;
}

async function seedPeople(db: Db, users: Map<string, string>): Promise<Record<PersonKey, string>> {
  const ids = {} as Record<PersonKey, string>;
  for (const key of Object.keys(PEOPLE) as PersonKey[]) {
    ids[key] = await ensureUser(db, users, emailOf(key), PEOPLE[key].name, PEOPLE[key].title);
  }
  return ids;
}

/** The firm `name` that `owner` created, created now if it isn't there. The owner trigger makes them its owner. */
async function ensureFirm(db: Db, name: string, timezone: string, owner: string): Promise<string> {
  const found = must(
    await db.from("workspaces").select("id").eq("kind", "org").eq("name", name).eq("created_by", owner),
    `look for ${name}`,
  );
  if (found[0]) return found[0].id;
  const { id } = must(
    await db.from("workspaces").insert({ kind: "org", name, timezone, created_by: owner }).select("id").single(),
    `create ${name}`,
  );
  report(1, `the firm ${name}`);
  return id;
}

async function seedFirm(db: Db, people: Record<PersonKey, string>): Promise<string> {
  const firmId = await ensureFirm(db, FIRM.name, FIRM.timezone, people.rachel);
  const members = new Set(
    must(await db.from("workspace_members").select("user_id").eq("workspace_id", firmId), "read the members").map(
      (m) => m.user_id,
    ),
  );
  const missing = (Object.keys(PEOPLE) as PersonKey[]).filter((key) => !members.has(people[key]));
  if (missing.length > 0) {
    must(
      await db
        .from("workspace_members")
        .insert(missing.map((key) => ({ workspace_id: firmId, user_id: people[key], role: PEOPLE[key].role })))
        .select("user_id"),
      "add the members",
    );
    report(missing.length, `${missing.map((key) => PEOPLE[key].name).join(", ")} to the firm`);
  }
  return firmId;
}

/** Ids by name, for the clients already in the firm. */
async function clientIds(db: Db, firmId: string): Promise<Map<string, string>> {
  const rows = await every("read the clients", (from, to) =>
    db.from("clients").select("id, name").eq("workspace_id", firmId).order("id").range(from, to),
  );
  return new Map(rows.map((c) => [c.name, c.id]));
}

async function seedClients(
  db: Db,
  firmId: string,
  people: Record<PersonKey, string>,
  generated: SyntheticFirm,
): Promise<Map<string, string>> {
  const ids = await clientIds(db, firmId);
  const rows: TablesInsert<"clients">[] = [];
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
  for (const chunk of chunks(rows)) {
    for (const c of must(await db.from("clients").insert(chunk).select("id, name"), "add the clients")) ids.set(c.name, c.id);
  }
  report(rows.length, `${rows.length} clients`);
  return ids;
}

async function seedMatters(
  db: Db,
  firmId: string,
  people: Record<PersonKey, string>,
  clients: Map<string, string>,
  generated: SyntheticFirm,
): Promise<Map<string, string>> {
  const ids = new Map(
    (
      await every("read the matters", (from, to) =>
        db.from("matters").select("id, number").eq("workspace_id", firmId).order("id").range(from, to),
      )
    ).map((m) => [m.number, m.id]),
  );
  // Each matter's place in the firm's pipelines, by stage name. The seed writes it through the columns,
  // as the server may, with the day it entered its stage; the database keeps status and the dates in step.
  const stageRows = must(
    await db.from("pipeline_stages").select("id, name, pipelines!inner(kind, practice_area)").eq("workspace_id", firmId),
    "read the pipelines",
  );
  const intakeStages = new Map(stageRows.filter((s) => s.pipelines.kind === "intake").map((s) => [s.name, s.id]));
  const workStages = new Map(
    stageRows.filter((s) => s.pipelines.kind === "work").map((s) => [`${fold(s.pipelines.practice_area ?? "")}|${fold(s.name)}`, s.id]),
  );
  const stageOf = (found: string | undefined, what: string) => {
    if (!found) throw new SeedError(`The firm's pipelines have no stage "${what}". Check the stage names in generate.ts and seed.ts.`);
    return found;
  };
  // The seed's now is 9:00 AM on Sunday, December 6; a matter moves at 10:00 AM on the day it moves.
  const today = SEED_NOW.toISOString().slice(0, 10);
  const daysBefore = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  // Every row names every column: in a bulk insert, a column one row leaves out is null, not its default.
  const place = (m: {
    status: Enums["matter_status"];
    practice: string;
    intakeStage: IntakeStage;
    workStage: string | null;
    enteredDaysAgo: number;
    conflicts: Enums["conflicts_status"];
    engagement: Enums["engagement_status"];
    feeTerms: Enums["fee_terms"] | null;
    jurisdiction: string | null;
    originating: PersonKey;
    opened: string;
    search?: true;
  }) => {
    const enteredAt = nyTime(`${daysBefore(m.enteredDaysAgo)} 10:00`);
    const openedAt = nyTime(`${m.opened} 09:00`);
    return {
      intake_stage_id: stageOf(intakeStages.get(m.intakeStage), m.intakeStage),
      // An open matter entered Open the day it opened, and its work stage since; a closed one entered Closed the day it closed.
      intake_entered_at: m.status === "open" ? openedAt : enteredAt,
      work_stage_id: m.status === "open" ? stageOf(workStages.get(`${fold(m.practice)}|${fold(m.workStage ?? "")}`), `${m.practice}: ${m.workStage}`) : null,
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
  const rows: TablesInsert<"matters">[] = [];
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
      ...place({ ...m, practice: m.practiceArea, opened: m.openedOn }),
      lead_id: people[m.lead],
      opened_on: m.openedOn,
      closed_on: m.closedOn,
      created_by: people[m.lead],
      created_at: nyTime(`${m.openedOn} 09:00`),
    });
  }
  for (const chunk of chunks(rows)) {
    for (const m of must(await db.from("matters").insert(chunk).select("id, number"), "add the matters")) ids.set(m.number, m.id);
  }
  report(rows.length, `${rows.length} matters`);
  return ids;
}

/** Contacts and the parties to matters, keyed by full name (unique in the seeded firm). */
async function seedContacts(
  db: Db,
  firmId: string,
  people: Record<PersonKey, string>,
  clients: Map<string, string>,
  generated: SyntheticFirm,
): Promise<Map<string, string>> {
  const ids = new Map(
    (
      await every("read the people", (from, to) =>
        db.from("people").select("id, first_name, last_name").eq("workspace_id", firmId).order("id").range(from, to),
      )
    ).map((p) => [`${p.first_name} ${p.last_name ?? ""}`.trim(), p.id]),
  );
  const rows: TablesInsert<"people">[] = [];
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
      // With their client, or when their matter opened. Every row names the same columns: PostgREST
      // fills a column some rows leave out with null, not its default.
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
  for (const chunk of chunks(rows)) {
    for (const p of must(await db.from("people").insert(chunk).select("id, first_name, last_name"), "add the people")) {
      ids.set(`${p.first_name} ${p.last_name ?? ""}`.trim(), p.id);
    }
  }
  report(rows.length, `${rows.length} contacts and parties`);
  return ids;
}

/** The parties to each matter that has none yet. */
async function seedParties(
  db: Db,
  firmId: string,
  people: Record<PersonKey, string>,
  matters: Map<string, string>,
  contacts: Map<string, string>,
  generated: SyntheticFirm,
): Promise<void> {
  const withParties = new Set(
    (
      await every("read the parties", (from, to) =>
        db.from("matter_parties").select("matter_id").eq("workspace_id", firmId).order("id").range(from, to),
      )
    ).map((p) => p.matter_id),
  );
  const rows: TablesInsert<"matter_parties">[] = [];
  const add = (matter: string, role: Enums["party_role"], person: string | null, organization: string | null) => {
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
  for (const chunk of chunks(rows)) must(await db.from("matter_parties").insert(chunk).select("id"), "add the parties");
  report(rows.length, `${rows.length} parties to matters`);
}

/**
 * Runs the conflict search on each hand-made matter waiting on one, once its parties are in, so its
 * hits are what the search finds. A matter searched on an earlier run is left as it is.
 */
async function seedConflictSearches(db: Db, matters: Map<string, string>): Promise<void> {
  let searched = 0;
  for (const number of Object.keys(MATTERS) as MatterNumber[]) {
    if (!(MATTERS[number] as MatterSeed).search) continue;
    const id = matters.get(number)!;
    const row = must(await db.from("matters").select("conflicts_checked_at").eq("id", id).single(), `read matter ${number}`);
    if (row.conflicts_checked_at) continue;
    must(await db.rpc("check_matter_conflicts", { target: id }), `run the conflict search on matter ${number}`);
    searched += 1;
  }
  report(searched, `${searched} conflict ${searched === 1 ? "search" : "searches"}`);
}

/** Calls, meetings and notes, for each client with none yet. Logging them moves last activity. */
async function seedActivities(
  db: Db,
  firmId: string,
  people: Record<PersonKey, string>,
  clients: Map<string, string>,
  matters: Map<string, string>,
  contacts: Map<string, string>,
  generated: SyntheticFirm,
): Promise<void> {
  const withActivity = new Set(
    (
      await every("read the activities", (from, to) =>
        db.from("activities").select("client_id").eq("workspace_id", firmId).order("id").range(from, to),
      )
    ).map((a) => a.client_id),
  );
  const rows: TablesInsert<"activities">[] = [];
  /** Whether each row is its client's pinned note, as the generated firm says. */
  const pinned: boolean[] = [];
  const acme = clients.get(CLIENTS.acme.name)!;
  if (!withActivity.has(acme)) {
    const at = nyTime(ACME_PIN.at);
    rows.push({ workspace_id: firmId, kind: "note", client_id: acme, occurred_at: at, body: ACME_PIN.body, created_by: people.rachel, created_at: at });
    pinned.push(true);
  }
  for (const a of generated.activities) {
    const clientId = clients.get(a.client)!;
    if (withActivity.has(clientId)) continue;
    rows.push({
      workspace_id: firmId,
      kind: a.kind,
      client_id: clientId,
      matter_id: a.matter ? matters.get(a.matter)! : null,
      person_id: a.person ? contacts.get(a.person)! : null,
      occurred_at: a.occurredAt,
      title: a.title,
      body: a.body,
      direction: a.direction,
      outcome: a.outcome,
      duration_minutes: a.durationMinutes,
      created_by: people[a.by],
      created_at: a.occurredAt,
    });
    pinned.push(a.pinned);
  }
  // Inserted rows come back in the order they were sent, so each id lines up with its row.
  const ids: string[] = [];
  for (const chunk of chunks(rows)) ids.push(...must(await db.from("activities").insert(chunk).select("id"), "add the activities").map((r) => r.id));
  report(rows.length, `${rows.length} calls, meetings and notes`);

  const pins: TablesInsert<"record_pins">[] = rows.flatMap((row, i) =>
    pinned[i] ? [{ workspace_id: firmId, object: "client", record_id: row.client_id!, activity_id: ids[i]!, pinned_by: row.created_by!, pinned_at: row.occurred_at! }] : [],
  );
  if (pins.length) must(await db.from("record_pins").insert(pins).select("record_id"), "pin the notes");
}

/** Tasks, for each client with none yet. */
async function seedTasks(
  db: Db,
  firmId: string,
  people: Record<PersonKey, string>,
  clients: Map<string, string>,
  matters: Map<string, string>,
  contacts: Map<string, string>,
  generated: SyntheticFirm,
): Promise<void> {
  const withTasks = new Set(
    (
      await every("read the tasks", (from, to) =>
        db.from("tasks").select("client_id").eq("workspace_id", firmId).order("id").range(from, to),
      )
    ).map((t) => t.client_id),
  );
  const rows: TablesInsert<"tasks">[] = [];
  for (const t of STORY_TASKS) {
    const clientId = clients.get(CLIENTS[t.client].name)!;
    if (withTasks.has(clientId)) continue;
    rows.push({
      workspace_id: firmId,
      title: t.title,
      client_id: clientId,
      matter_id: matters.get(t.matter)!,
      due_at: nyTime(t.due),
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
  for (const chunk of chunks(rows)) must(await db.from("tasks").insert(chunk).select("id"), "add the tasks");
  report(rows.length, `${rows.length} tasks`);
}

async function seedMailbox(
  db: Db,
  firmId: string,
  people: Record<PersonKey, string>,
  clients: Map<string, string>,
  matters: Map<string, string>,
): Promise<void> {
  const found = must(
    await db.from("mailboxes").select("id").eq("workspace_id", firmId).eq("address", RACHEL),
    "look for Rachel's mailbox",
  );
  let mailboxId = found[0]?.id;
  if (!mailboxId) {
    mailboxId = must(
      await db
        .from("mailboxes")
        .insert({ workspace_id: firmId, owner_id: people.rachel, address: RACHEL, provider: "synthetic" })
        .select("id")
        .single(),
      "create Rachel's mailbox",
    ).id;
    report(1, `the mailbox ${RACHEL}`);
  }

  const threads = new Map(
    must(
      await db.from("mail_threads").select("id, subject").eq("mailbox_id", mailboxId).eq("workspace_id", firmId),
      "read the threads",
    ).map((t) => [t.subject, t.id]),
  );
  const withMessages = new Set(
    must(await db.from("mail_messages").select("thread_id").eq("workspace_id", firmId), "read the messages").map(
      (m) => m.thread_id,
    ),
  );

  let newThreads = 0;
  for (const thread of THREADS) {
    const known = threads.get(thread.subject);
    const threadId =
      known ??
      must(
        await db
          .from("mail_threads")
          .insert({
            mailbox_id: mailboxId,
            workspace_id: firmId,
            subject: thread.subject,
            // Filing to a matter files to its client too (a trigger fills client_id in).
            matter_id: thread.filed && "matter" in thread.filed ? matters.get(thread.filed.matter)! : null,
            client_id: thread.filed && "client" in thread.filed ? clients.get(CLIENTS[thread.filed.client].name)! : null,
            last_message_at: thread.messages
              .map((m) => nyTime(m.at))
              .sort()
              .at(-1)!,
          })
          .select("id")
          .single(),
        `add the thread "${thread.subject}"`,
      ).id;
    if (!known) newThreads++;
    if (withMessages.has(threadId)) continue;

    const rows: TablesInsert<"mail_messages">[] = thread.messages.map((m) => {
      const own = m.from === "rachel";
      const sender = typeof m.from === "string" ? { name: PEOPLE[m.from].name, address: emailOf(m.from) } : m.from;
      return {
        thread_id: threadId,
        workspace_id: firmId,
        direction: own ? "outbound" : "inbound",
        from_name: sender.name,
        from_address: sender.address,
        to_addresses: m.to,
        cc_addresses: m.cc ?? [],
        sent_at: nyTime(m.at),
        body_text: m.body,
      };
    });
    must(await db.from("mail_messages").insert(rows).select("id"), `add the messages in "${thread.subject}"`);
  }
  report(newThreads, `${newThreads} email threads`);
}

async function main() {
  const db = connect();
  const users = await listUsers(db);

  console.log(`Seeding ${FIRM.name}`);
  const people = await seedPeople(db, users);
  const firmId = await seedFirm(db, people);
  const generated = generateFirm(20261206, SEED_NOW);
  const clients = await seedClients(db, firmId, people, generated);
  const matters = await seedMatters(db, firmId, people, clients, generated);
  const contacts = await seedContacts(db, firmId, people, clients, generated);
  await seedParties(db, firmId, people, matters, contacts, generated);
  await seedConflictSearches(db, matters);
  await seedActivities(db, firmId, people, clients, matters, contacts, generated);
  await seedTasks(db, firmId, people, clients, matters, contacts, generated);
  await seedMailbox(db, firmId, people, clients, matters);

  console.log(`Seeding ${SECOND_FIRM.name}`);
  const { owner } = SECOND_FIRM;
  const avery = await ensureUser(db, users, owner.email, owner.name, owner.title);
  await ensureFirm(db, SECOND_FIRM.name, SECOND_FIRM.timezone, avery);

  if (added === 0) console.log("\nNothing to add: both firms are already seeded.");
  console.log(`
Sign in at http://localhost:3000/sign-in as any of:
${(Object.keys(PEOPLE) as PersonKey[]).map((k) => `  ${emailOf(k).padEnd(34)} ${PEOPLE[k].title}, ${PEOPLE[k].role}`).join("\n")}
  ${owner.email.padEnd(34)} ${owner.title}, owner of ${SECOND_FIRM.name} (no clients yet)
The sign-in code arrives in the local mailbox (Mailpit) at http://127.0.0.1:54324.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof SeedError ? error.message : error);
  process.exitCode = 1;
});
