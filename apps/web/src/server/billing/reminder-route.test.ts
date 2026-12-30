import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { StructuredModel } from "@spector/brain";
import type { ReminderDraft } from "@spector/core";
import { memberOf, openLocalDb, SEED, SEED_CONTACTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";

/**
 * The note on a past-due invoice's email, through its route (/api/billing/invoices/[id]/reminder): what the model is
 * given of the file, and when it isn't asked at all. Against a local Postgres with the real migrations and the demo
 * firm, answering from recordings: never a paid call. Dana owns the firm, Sam leads the dispute and can't open the
 * lease, and Priya is a paralegal, who sees no billing.
 */
let db: LocalDb;
let member: MemberRow | null = null;
/** What the model was given, call by call. */
const asked: string[] = [];
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/member")>()),
  currentMember: async () => member,
  requireMember: async () => {
    if (!member) throw new Error("redirect:/sign-in");
    return member;
  },
}));
vi.mock("@spector/brain", async (importActual) => {
  const actual = await importActual<typeof import("@spector/brain")>();
  return {
    ...actual,
    invoicesFixtureModel: (): StructuredModel => {
      const model = actual.invoicesFixtureModel();
      return { generate: (req) => (asked.push((req.user as { text?: string }[]).map((p) => p.text ?? "").join("\n")), model.generate(req)) };
    },
  };
});
const { POST } = await import("@/app/api/billing/invoices/[id]/reminder/route");

const ORIGIN = "http://localhost:3000";
const { firmId, clients } = SEED;
const { dana, sam, priya } = SEED.people;
const { contractDispute, leaseRenewal } = SEED.matters;

let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
/** The two past-due invoices of the demo firm: the dispute's was paid in part, and a card for the rest declined. */
let invoice: string;
let lease: string;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};
const server = async <T>(sql: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T>(sql, params))).rows;
const made: string[] = [];
/** Something logged on the dispute some days ago, unless it says otherwise. */
async function log(body: string, over: { kind?: string; days?: number; matter?: string | null; client?: string | null; person?: string | null; marked?: string; outcome?: string; by?: string } = {}): Promise<void> {
  const [a] = await server<{ id: string }>(
    `insert into public.activities (workspace_id, kind, client_id, matter_id, person_id, occurred_at, body, marked, outcome, created_by)
     values ($1, $2::public.activity_kind, $3, $4, $5, now() - make_interval(days => $6), $7, $8, $9, $10) returning id::text as id`,
    [firmId, over.kind ?? "call", over.client ?? null, over.matter === undefined ? contractDispute : over.matter, over.person === undefined ? SEED_CONTACTS.marcus : over.person, over.days ?? 3, body, over.marked ?? null, over.outcome ?? null, over.by ?? dana],
  );
  made.push(a!.id);
}
const HOPES = "Marcus hopes to pay the rest once their insurer pays the claim.";

const ask = async (id: string = invoice, { headers = { origin: ORIGIN }, signal }: { headers?: Record<string, string>; signal?: AbortSignal } = {}) => {
  const res = await POST(new Request(`${ORIGIN}/api/billing/invoices/${id}/reminder`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: "{}", signal }), { params: Promise.resolve({ id }) } as never);
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { draft?: ReminderDraft; error?: string } };
};
const given = () => asked.at(-1) ?? "";
const pastDue = async (matter: string) => (await server<{ id: string }>(`select i.id::text as id from public.invoices i where i.matter_id = $1 and i.status = 'open' and i.due_on < now()::date order by i.due_on limit 1`, [matter]))[0]!.id;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-invoice-reminder-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const who = async (id: string) => (await memberOf(db, id, firmId))!;
  people = { dana: await who(dana), sam: await who(sam), priya: await who(priya) };
  [invoice, lease] = [await pastDue(contractDispute), await pastDue(leaseRenewal)];
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  asked.length = 0;
  as("dana");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  if (made.length) await server("delete from public.activities where id = any($1::uuid[])", [made.splice(0)]);
});

describe("the note on a past-due invoice's email", () => {
  it("is drafted from what's on file, with what it rests on, and nothing is sent or changed", async () => {
    await log(HOPES);
    const state = () => server("select (select count(*) from public.email_outbox)::int as mail, (select count(*) from public.invoice_events)::int as events, i.version, i.updated_at from public.invoices i where i.id = $1", [invoice]);
    const was = await state();
    const { status, cache, body } = await ask();
    expect([status, cache]).toEqual([200, "private, no-store"]);
    expect(body.draft).toMatchObject({
      status: "drafted",
      text: "Thank you for your payment of $5,000.00. Part of this invoice for the Bellhaven contract dispute is still unpaid.\n\nYou mentioned that you hoped to pay the rest once your insurer pays the claim. Is that still so, or can you say when we can expect it?",
      // The third was recorded as "Please pay within 7 days, before interest is added."
      dropped: 1,
    });
    const from = body.draft?.status === "drafted" ? body.draft.from : [];
    expect(from.map((f) => [f.kind, f.who ?? null])).toEqual([["invoice", null], ["payment", null], ["said", "Marcus Hale"]]);
    expect(from[2]).toMatchObject({ label: expect.stringMatching(/^Call on \w+ \d+, 20\d\d$/), text: HOPES, href: `/matters/${contractDispute}` });
    expect(await state()).toEqual(was);
    expect(await server(`select purpose, member_id as who, matter_id as matter, outcome from public.ai_work_log where purpose = 'invoices_collections'`)).toEqual([{ purpose: "invoices_collections", who: dana, matter: contractDispute, outcome: "ok" }]);
  });

  it("is written from how the invoice stands and the money that came, in code's words", async () => {
    await ask();
    expect(given()).toMatch(/<reminder to="Marcus Hale" at="Bellhaven Marine Supply Inc\." from="Dana Okafor" firm="Marrow &amp; Lisle LLP" matter="Bellhaven contract dispute" today="\w+, \w+ \d+, 20\d\d">/);
    expect(given()).toMatch(/kind="invoice" of="Invoice ML-20\d\d-0141">Issued \w+ \d+, 20\d\d for \$13,635\.00, and due \w+ \d+, 20\d\d\. \$8,635\.00 is still due\. It is 1[78] days past due\.</);
    expect(given()).toMatch(/kind="payment" of="Payment on [^"]+">The client paid \$5,000\.00 by check, and it was received on /);
    expect(given()).toMatch(/kind="payment" of="Card on [^"]+">A payment of \$8,635\.00 by card on [^<]+ did not go through\.</);
    // Who took it in, its reference and the card's number are the firm's own.
    expect(given()).not.toMatch(/4502|0002|Sam /);
  });

  it("has only the lines about paying the firm, since the invoice went out, with the client or a colleague's own note", async () => {
    await log("Went over the exhibits for the hearing.\nMarcus will pay half in January.\nAsked about parking.");
    await log("Omitted: old promise to pay the bill.", { days: 60 });
    await log("Left a message about the unpaid bill.", { outcome: "left_voicemail" });
    await log("Their counsel says Coastline will pay the bill.", { person: null, marked: "offer" });
    await log("Bill goes to accounting on the first of the month.", { kind: "note", person: null, matter: null, client: clients.bellhaven });
    await log("The lease invoice is paid out of another account.", { matter: leaseRenewal });
    await ask();
    const said = [...given().matchAll(/kind="said" of="([^"]*)"(?: with="([^"]*)")?>([^<]*)</g)].map((m) => [m[1]!.split(" on ")[0], m[2] ?? null, m[3]]);
    expect(said).toEqual([
      ["Call", "Marcus Hale", "Marcus will pay half in January."],
      ["Note", null, "Bill goes to accounting on the first of the month."],
    ]);
  });

  it("never has a call with someone who isn't the client's, or a line that names another client", async () => {
    const [other] = await server<{ id: string }>("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Nora', 'Quinn', $2) returning id::text as id", [firmId, dana]);
    await log("Nora says Coastline will pay the balance.", { person: other!.id });
    await log("Marcus will pay the balance when Ridgeway Holdings LLC pays him.");
    await ask();
    expect(given()).not.toMatch(/kind="said"/);
    expect(given()).not.toMatch(/Nora|Ridgeway/);
    await server("delete from public.activities where person_id = $1", [other!.id]);
    await server("delete from public.people where id = $1", [other!.id]);
  });

  it("has a meeting's shared notes, and not a private event's, a private note, or one where someone refused AI use", async () => {
    const meeting = async (note: string, over: { guest?: string; role?: string; visibility?: string; event?: string } = {}) => {
      const [s] = await server<{ id: string }>(
        `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, organizer_id, starts_at, ends_at, time_zone, created_by, event_id)
         values ($1, 'Check-in', $2, $3, $4, now() - interval '2 days', now() - interval '47 hours', 'America/New_York', $4, $5) returning id::text as id`,
        [firmId, clients.bellhaven, contractDispute, dana, over.event ?? null],
      );
      const [p] = await server<{ id: string }>("insert into public.meeting_participants (session_id, workspace_id, guest_name, role, added_by) values ($1, $2, $3, $4, $5) returning id::text as id", [s!.id, firmId, over.guest ?? "Marcus Hale", over.role ?? null, dana]);
      await server("insert into public.meeting_notes (session_id, workspace_id, author_id, body, visibility) values ($1, $2, $3, $4, $5)", [s!.id, firmId, dana, note, over.visibility ?? "matter"]);
      return { id: s!.id, guest: p!.id };
    };
    await meeting("Marcus says the invoice went to the wrong inbox.");
    const refused = await meeting("Marcus will pay the bill in March.");
    await meeting("The bill can wait, between us.", { visibility: "private" });
    await meeting("Coastline's counsel asked who pays our bill.", { guest: "Nora Quinn", role: "opposing_counsel" });
    await server("insert into public.meeting_consents (participant_id, workspace_id, purpose, decision, notice_version, recorded_by) values ($1, $2, 'ai_use', 'refused', '1', $3)", [refused.guest, firmId, dana]);
    await ask();
    expect([...given().matchAll(/kind="said"[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(["Marcus says the invoice went to the wrong inbox."]);
    // Who refused is kept, so the meetings are called off and not deleted.
    await server("update public.meeting_sessions set state = 'canceled' where title = 'Check-in'");
  });

  it("isn't shown when it says what the file doesn't", async () => {
    // Recorded as "Interest is accruing on the balance at 1.5% a month."
    expect((await ask(lease)).body).toEqual({ draft: { status: "unbacked" } });
  });

  it("isn't there for anyone who can't open the invoice, on a draft, or with the switch off", async () => {
    as("sam");
    expect(await ask(lease)).toMatchObject({ status: 404, body: { error: "This invoice isn't available." } });
    expect((await ask()).status).toBe(200);
    asked.length = 0;
    as("priya");
    for (const id of [invoice, lease]) expect((await ask(id)).status).toBe(404);
    as("dana");
    const [draft] = await server<{ id: string }>("select id::text as id from public.invoices where matter_id = $1 and status = 'draft' limit 1", [contractDispute]);
    for (const id of [draft!.id, "nope", crypto.randomUUID()]) expect((await ask(id)).status).toBe(404);
    as(null);
    expect((await ask()).status).toBe(401);
    as("dana");
    expect((await ask(invoice, { headers: { origin: "https://elsewhere.example" } })).status).toBe(403);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    vi.stubEnv("SPECTOR_AI_FEATURES", "invoices-narratives");
    expect((await ask()).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it("isn't written for an invoice that isn't past due, is covered by what's on its way, or is held, and says which", async () => {
    const [open] = await server<{ id: string }>("select id::text as id from public.invoices where status = 'open' and due_on >= now()::date + 1 limit 1");
    expect(await ask(open!.id)).toMatchObject({ status: 409, body: { error: "This invoice isn't past due, so there's nothing to remind them of." } });

    await db.asMember(dana, (q) => q.query("select public.invoice_pause_reminders($1, true)", [invoice]));
    expect(await ask()).toMatchObject({ status: 409, body: { error: "Reminders are held back for this invoice, so Spector doesn't draft one." } });
    await db.asMember(dana, (q) => q.query("select public.invoice_pause_reminders($1, false)", [invoice]));
    expect((await ask()).status).toBe(200);

    const way = async (cents: number) =>
      (await server<{ id: string }>(
        `insert into public.payments (workspace_id, invoice_id, method, status, amount_cents, destination, received_on, settles_on, provider, idempotency_key) select workspace_id, id, 'bank_transfer', 'processing', $2, 'operating', now()::date, now()::date + 3, 'simulated', gen_random_uuid() from public.invoices where id = $1 returning id::text as id`,
        [invoice, cents],
      ))[0]!.id;
    const part = await way(100_000);
    asked.length = 0;
    expect((await ask()).status).toBe(200);
    expect(given()).toMatch(/A bank transfer of \$1,000\.00 is on its way\. It should arrive on /);
    const rest = await way(763_500);
    expect(await ask()).toMatchObject({ status: 409, body: { error: "A bank transfer on its way covers what's due, so there's nothing to remind them of." } });
    await server("delete from public.payments where id = any($1::uuid[])", [[part, rest]]);
  });

  it("isn't written for a client who declined AI use, or once the person has gone", async () => {
    await server("update public.clients set ai_consent = false where id = $1", [clients.bellhaven]);
    expect(await ask()).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    await server("update public.clients set ai_consent = null where id = $1", [clients.bellhaven]);
    expect((await ask(invoice, { signal: AbortSignal.abort() })).status).toBe(499);
    expect(asked).toEqual([]);
  });
});
