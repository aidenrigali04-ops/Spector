/**
 * Seeds the local stack with Hale & Ortiz LLP, a fictional New York firm: five people, five
 * clients, six matters and a synthetic mailbox for Rachel Lee. Everyone and everything here is
 * made up, and every address is on a reserved `.example` domain.
 *
 *   pnpm db:reset && pnpm db:seed
 *
 * Running it again adds whatever is missing and changes nothing that is already there, so a seed
 * that stopped halfway can simply be run again. It refuses to run against anything but the local
 * stack: it creates users with the server's key.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database, TablesInsert } from "../src/database.types";

type Db = SupabaseClient<Database>;
type Role = Database["public"]["Enums"]["member_role"];

const FIRM = { name: "Hale & Ortiz LLP", timezone: "America/New_York" };
const DOMAIN = "haleortiz.example";

const PEOPLE = {
  rachel: { name: "Rachel Lee", title: "Partner", role: "owner" },
  marcus: { name: "Marcus Ortiz", title: "Partner", role: "admin" },
  priya: { name: "Priya Shah", title: "Associate", role: "attorney" },
  daniel: { name: "Daniel Kim", title: "Paralegal", role: "paralegal" },
  sofia: { name: "Sofia Alvarez", title: "Billing coordinator", role: "billing" },
} satisfies Record<string, { name: string; title: string; role: Role }>;
type PersonKey = keyof typeof PEOPLE;

const emailOf = (key: PersonKey) => `${PEOPLE[key].name.toLowerCase().replace(" ", ".")}@${DOMAIN}`;

/** Client numbers follow the order the firm took them on: Acme first, Lopez last. */
const CLIENTS = {
  acme: {
    kind: "organization",
    name: "Acme Corp",
    email: "jordan.park@acme.example",
    phone: "(212) 555-0142",
    since: "2021-03-15",
  },
  smith: {
    kind: "organization",
    name: "Smith Dental Group PLLC",
    email: "alan@smithdental.example",
    phone: "(718) 555-0123",
    since: "2023-05-08",
  },
  greer: {
    kind: "person",
    name: "Helen Greer",
    email: "hgreer@mail.example",
    phone: "(914) 555-0131",
    since: "2024-06-12",
  },
  orbit: {
    kind: "organization",
    name: "Orbit Robotics Inc.",
    email: "sana@orbit.example",
    phone: "(415) 555-0167",
    since: "2025-02-10",
  },
  lopez: {
    kind: "person",
    name: "Maria Lopez",
    email: "maria.lopez@mail.example",
    phone: "(917) 555-0186",
    since: "2026-12-04",
  },
} satisfies Record<
  string,
  {
    kind: Database["public"]["Enums"]["client_kind"];
    name: string;
    email: string;
    phone: string;
    since: string;
  }
>;
type ClientKey = keyof typeof CLIENTS;

interface MatterSeed {
  client: ClientKey;
  name: string;
  practice: string;
  status: Database["public"]["Enums"]["matter_status"];
  stage: string | null;
  lead: PersonKey;
  opened: string;
}

const MATTERS = {
  "1001.009": {
    client: "acme",
    name: "Office lease renewal",
    practice: "Real estate",
    status: "open",
    stage: "Negotiating",
    lead: "marcus",
    opened: "2026-10-06",
  },
  "1001.014": {
    client: "acme",
    name: "Vendor NDA",
    practice: "Commercial",
    status: "open",
    stage: "Drafting",
    lead: "rachel",
    opened: "2026-11-30",
  },
  "1018.003": {
    client: "smith",
    name: "Smith v. Jones",
    practice: "Litigation",
    status: "open",
    stage: "Motion practice",
    lead: "rachel",
    opened: "2026-08-17",
  },
  "1027.001": {
    client: "greer",
    name: "Estate plan",
    practice: "Trusts & estates",
    status: "open",
    stage: "Signing",
    lead: "priya",
    opened: "2026-11-02",
  },
  "1035.002": {
    client: "orbit",
    name: "Series A financing",
    practice: "Corporate",
    status: "open",
    stage: "Diligence",
    lead: "marcus",
    opened: "2026-10-20",
  },
  "1042.001": {
    client: "lopez",
    name: "Employment claim",
    practice: "Employment",
    status: "intake",
    stage: null,
    lead: "rachel",
    opened: "2026-12-05",
  },
} satisfies Record<string, MatterSeed>;
type MatterNumber = keyof typeof MATTERS;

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
    filed: { matter: "1042.001" },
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
    filed: { matter: "1035.002" },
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
    filed: { matter: "1018.003" },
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
    filed: { matter: "1027.001" },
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

/** "2026-11-28 09:14" in New York, as an instant. Seed dates all fall in standard time. */
const nyTime = (local: string) => new Date(`${local.replace(" ", "T")}:00-05:00`).toISOString();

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

async function seedPeople(db: Db): Promise<Record<PersonKey, string>> {
  const existing = new Map<string, string>();
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new SeedError(`Could not list users: ${error.message}`);
    for (const u of data.users) if (u.email) existing.set(u.email.toLowerCase(), u.id);
    if (data.users.length < 1000) break;
  }

  const ids = {} as Record<PersonKey, string>;
  for (const key of Object.keys(PEOPLE) as PersonKey[]) {
    const email = emailOf(key);
    const found = existing.get(email);
    if (found) {
      ids[key] = found;
      continue;
    }
    // A confirmed email and no password: they sign in with an emailed code, then an authenticator app.
    const { data, error } = await db.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { display_name: PEOPLE[key].name, title: PEOPLE[key].title },
    });
    if (error) throw new SeedError(`Could not add ${PEOPLE[key].name}: ${error.message}`);
    ids[key] = data.user.id;
    console.log(`  added ${PEOPLE[key].name} <${email}>`);
  }
  return ids;
}

async function seedFirm(db: Db, people: Record<PersonKey, string>): Promise<string> {
  const found = must(
    await db
      .from("workspaces")
      .select("id")
      .eq("kind", "org")
      .eq("name", FIRM.name)
      .eq("created_by", people.rachel),
    "look for the firm",
  );
  const firmId = found[0]?.id ?? (await createFirm(db, people.rachel));

  const members = new Set(
    must(
      await db.from("workspace_members").select("user_id").eq("workspace_id", firmId),
      "read the members",
    ).map((m) => m.user_id),
  );
  const missing = (Object.keys(PEOPLE) as PersonKey[]).filter((key) => !members.has(people[key]));
  if (missing.length > 0) {
    must(
      await db
        .from("workspace_members")
        .insert(
          missing.map((key) => ({
            workspace_id: firmId,
            user_id: people[key],
            role: PEOPLE[key].role,
          })),
        )
        .select("user_id"),
      "add the members",
    );
    console.log(`  added ${missing.map((key) => PEOPLE[key].name).join(", ")} to the firm`);
  }
  return firmId;
}

/** The owner trigger makes Rachel, who creates the firm, its owner. */
async function createFirm(db: Db, rachel: string): Promise<string> {
  const { id } = must(
    await db
      .from("workspaces")
      .insert({ kind: "org", name: FIRM.name, timezone: FIRM.timezone, created_by: rachel })
      .select("id")
      .single(),
    "create the firm",
  );
  console.log(`  created ${FIRM.name}`);
  return id;
}

async function seedClients(
  db: Db,
  firmId: string,
  rachel: string,
): Promise<Record<ClientKey, string>> {
  const existing = new Map(
    must(
      await db.from("clients").select("id, name").eq("workspace_id", firmId),
      "read the clients",
    ).map((c) => [c.name, c.id]),
  );
  const missing = (Object.keys(CLIENTS) as ClientKey[]).filter(
    (key) => !existing.has(CLIENTS[key].name),
  );
  if (missing.length > 0) {
    const rows: TablesInsert<"clients">[] = missing.map((key) => {
      const c = CLIENTS[key];
      return {
        workspace_id: firmId,
        kind: c.kind,
        name: c.name,
        email: c.email,
        phone: c.phone,
        created_by: rachel,
        created_at: nyTime(`${c.since} 10:00`),
      };
    });
    for (const c of must(
      await db.from("clients").insert(rows).select("id, name"),
      "add the clients",
    )) {
      existing.set(c.name, c.id);
    }
    console.log(`  added ${missing.length} clients`);
  }

  const ids = {} as Record<ClientKey, string>;
  for (const key of Object.keys(CLIENTS) as ClientKey[])
    ids[key] = existing.get(CLIENTS[key].name)!;
  return ids;
}

async function seedMatters(
  db: Db,
  firmId: string,
  people: Record<PersonKey, string>,
  clients: Record<ClientKey, string>,
): Promise<Record<MatterNumber, string>> {
  const existing = new Map(
    must(
      await db.from("matters").select("id, number").eq("workspace_id", firmId),
      "read the matters",
    ).map((m) => [m.number, m.id]),
  );
  const missing = (Object.keys(MATTERS) as MatterNumber[]).filter((n) => !existing.has(n));
  if (missing.length > 0) {
    const rows: TablesInsert<"matters">[] = missing.map((number) => {
      const m: MatterSeed = MATTERS[number];
      return {
        workspace_id: firmId,
        client_id: clients[m.client],
        number,
        name: m.name,
        practice_area: m.practice,
        status: m.status,
        stage: m.stage,
        lead_id: people[m.lead],
        opened_on: m.opened,
        created_by: people.rachel,
      };
    });
    for (const m of must(
      await db.from("matters").insert(rows).select("id, number"),
      "add the matters",
    )) {
      existing.set(m.number, m.id);
    }
    console.log(`  opened ${missing.length} matters`);
  }

  const ids = {} as Record<MatterNumber, string>;
  for (const n of Object.keys(MATTERS) as MatterNumber[]) ids[n] = existing.get(n)!;
  return ids;
}

async function seedMailbox(
  db: Db,
  firmId: string,
  people: Record<PersonKey, string>,
  clients: Record<ClientKey, string>,
  matters: Record<MatterNumber, string>,
): Promise<void> {
  const found = must(
    await db.from("mailboxes").select("id").eq("workspace_id", firmId).eq("address", RACHEL),
    "look for Rachel's mailbox",
  );
  const mailboxId = found[0]?.id ?? (await createMailbox(db, firmId, people.rachel));

  const threads = new Map(
    must(
      await db
        .from("mail_threads")
        .select("id, subject")
        .eq("mailbox_id", mailboxId)
        .eq("workspace_id", firmId),
      "read the threads",
    ).map((t) => [t.subject, t.id]),
  );
  const withMessages = new Set(
    must(
      await db.from("mail_messages").select("thread_id").eq("workspace_id", firmId),
      "read the messages",
    ).map((m) => m.thread_id),
  );

  let added = 0;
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
            matter_id:
              thread.filed && "matter" in thread.filed ? matters[thread.filed.matter] : null,
            client_id:
              thread.filed && "client" in thread.filed ? clients[thread.filed.client] : null,
            last_message_at: thread.messages
              .map((m) => nyTime(m.at))
              .sort()
              .at(-1)!,
          })
          .select("id")
          .single(),
        `add the thread "${thread.subject}"`,
      ).id;
    if (!known) added++;
    if (withMessages.has(threadId)) continue;

    const rows: TablesInsert<"mail_messages">[] = thread.messages.map((m) => {
      const own = m.from === "rachel";
      const sender =
        typeof m.from === "string"
          ? { name: PEOPLE[m.from].name, address: emailOf(m.from) }
          : m.from;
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
    must(
      await db.from("mail_messages").insert(rows).select("id"),
      `add the messages in "${thread.subject}"`,
    );
  }
  if (added > 0) console.log(`  added ${added} email threads`);
}

async function createMailbox(db: Db, firmId: string, rachel: string): Promise<string> {
  const { id } = must(
    await db
      .from("mailboxes")
      .insert({ workspace_id: firmId, owner_id: rachel, address: RACHEL, provider: "synthetic" })
      .select("id")
      .single(),
    "create Rachel's mailbox",
  );
  console.log(`  created the mailbox ${RACHEL}`);
  return id;
}

async function main() {
  const db = connect();
  console.log(`Seeding ${FIRM.name}`);
  const people = await seedPeople(db);
  const firmId = await seedFirm(db, people);
  const clients = await seedClients(db, firmId, people.rachel);
  const matters = await seedMatters(db, firmId, people, clients);
  await seedMailbox(db, firmId, people, clients, matters);

  console.log(`
Done. Sign in at http://localhost:3000/sign-in as any of:
${(Object.keys(PEOPLE) as PersonKey[]).map((k) => `  ${emailOf(k).padEnd(34)} ${PEOPLE[k].title}, ${PEOPLE[k].role}`).join("\n")}
The sign-in code arrives in the local mailbox (Mailpit) at http://127.0.0.1:54324.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof SeedError ? error.message : error);
  process.exitCode = 1;
});
