import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { StructuredModel } from "@spector/brain";
import type { TermsAnswer } from "@spector/core";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";

/**
 * A draft beside its signed agreement's terms, through the route (/api/billing/invoices/[id]/terms). Against a local
 * Postgres with the real migrations and the demo firm, answering from recordings: never a paid call. Dana owns the firm,
 * Sam leads the dispute and can't open Bellhaven's lease, and Priya is a paralegal, who sees no billing.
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
      return { generate: (req) => (asked.push(JSON.stringify(req.user)), model.generate(req)) };
    },
  };
});
const { POST } = await import("@/app/api/billing/invoices/[id]/terms/route");
const { hasSignedTermsOn } = await import("./terms");

const ORIGIN = "http://localhost:3000";
const { firmId, clients } = SEED;
const { dana, sam } = SEED.people;
const { contractDispute, leaseRenewal } = SEED.matters;
const LETTER = SEED_AGREEMENTS.engagementCompleted;
const CLAUSE = "currently $450 per hour for Dana Okafor";

let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};
const server = async <T>(sql: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T>(sql, params))).rows;
const asDana = async <T>(sql: string, params: unknown[] = []) => (await db.asMember(dana, (q) => q.query<T>(sql, params))).rows;

const time = (who: string, dollars: number, over: Record<string, unknown> = {}) => ({ kind: "time", entry_date: "2026-12-10", timekeeper_id: who, description: "Drafted the answer", minutes: 60, rate_cents: dollars * 100, ...over });
async function draft(lines: unknown[], matter: string = contractDispute): Promise<string> {
  const d = (await asDana<{ id: string }>("select id::text as id from public.invoice_create_draft($1)", [matter]))[0]!;
  await asDana("select public.invoice_save_draft($1, (select version from public.invoices where id = $1), $2::jsonb, $3::jsonb)", [d.id, JSON.stringify({ terms: "net_30", recipients: [] }), JSON.stringify(lines)]);
  return d.id;
}
const ask = async (id: string, { headers = { origin: ORIGIN }, signal }: { headers?: Record<string, string>; signal?: AbortSignal } = {}) => {
  const res = await POST(new Request(`${ORIGIN}/api/billing/invoices/${id}/terms`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: "{}", signal }), { params: Promise.resolve({ id }) } as never);
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Partial<TermsAnswer> & { error?: string } };
};
const logged = () => server<{ purpose: string; memberId: string; matterId: string | null; outcome: string }>(`select purpose, member_id as "memberId", matter_id as "matterId", outcome from public.ai_work_log where purpose = 'invoices_prebill' order by id desc`);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-invoice-terms-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const who = async (id: string) => (await memberOf(db, id, firmId))!;
  people = { dana: await who(dana), sam: await who(sam), priya: await who(SEED.people.priya) };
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
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a draft beside the signed agreement's terms", () => {
  it("says which lines aren't at the agreed rate, with the clause, and changes nothing", async () => {
    const id = await draft([time(dana, 650), time(sam, 475), time(dana, 450, { description: "Call with the client" })]);
    const version = async () => (await asDana<{ v: number }>("select version as v from public.invoices where id = $1", [id]))[0]!.v;
    const [was, before] = [await version(), (await logged()).length];
    const { status, cache, body } = await ask(id);
    expect([status, cache]).toEqual([200, "private, no-store"]);
    expect(body).toMatchObject({
      read: [{ id: LETTER }],
      left: [],
      check: {
        status: "compared",
        differ: [{ kind: "rate", agreementId: LETTER, words: CLAUSE, lines: [1], text: "Line 1 bills Dana Okafor at $650.00 an hour. The agreement has $450.00.", from: { text: expect.stringContaining(CLAUSE) } }],
        read: [],
        agree: [{ lines: [3], text: "Line 3 bills the agreed $450.00 an hour." }],
        other: 1,
        dropped: 0,
      },
    });
    expect(await version()).toBe(was);
    const rows = await logged();
    expect(rows).toHaveLength(before + 1);
    expect(rows[0]).toEqual({ purpose: "invoices_prebill", memberId: dana, matterId: contractDispute, outcome: "ok" });
  });

  it("gives the model this draft and its matter's own agreement, and no other matter's", async () => {
    await ask(await draft([time(dana, 650, { description: "Read the bill of lading" })]));
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("Read the bill of lading");
    expect(asked[0]).toContain(CLAUSE);
    expect(asked[0]!.match(/<document /g)).toHaveLength(1);
    expect(asked[0]).not.toMatch(/Ridgeway|lease renewal/i);
    // A place to sign is read as that, never as what someone put in it.
    expect(asked[0]).toContain("[Signature, for");
  });

  it("isn't there for anyone who can't open the draft, nor once it's an invoice", async () => {
    const [lease, dispute] = [await draft([time(dana, 650)], leaseRenewal), await draft([time(dana, 650)])];
    as("sam");
    expect(await ask(lease)).toMatchObject({ status: 404, body: { error: "This draft isn't available." } });
    expect((await ask(dispute)).status).toBe(200);
    asked.length = 0;
    as("priya");
    for (const id of [lease, dispute]) expect((await ask(id)).status).toBe(404);
    as(null);
    expect((await ask(dispute)).status).toBe(401);
    as("dana");
    await asDana("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [dispute, crypto.randomUUID()]);
    expect((await ask(dispute)).status).toBe(404);
    for (const id of ["not-an-id", crypto.randomUUID()]) expect((await ask(id)).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it("answers without a model when nothing signed is there to read", async () => {
    const id = await draft([time(dana, 650)], leaseRenewal);
    const before = (await logged()).length;
    // The lease's own agreement is still out for signature, and the client has none of its own.
    expect(await ask(id)).toMatchObject({ status: 200, body: { check: { status: "empty" }, read: [], left: [] } });
    expect(await db.asMember(dana, (q) => hasSignedTermsOn(q, firmId, leaseRenewal, clients.bellhaven))).toBe(false);
    expect(await db.asMember(dana, (q) => hasSignedTermsOn(q, firmId, contractDispute, clients.bellhaven))).toBe(true);
    expect((await logged()).length).toBe(before);
    expect(asked).toEqual([]);
  });

  it("takes a client's own agreement for a matter that has none, and no other client's", async () => {
    const id = await draft([time(dana, 650)], leaseRenewal);
    await server("update public.agreements set matter_id = null where id = $1", [LETTER]);
    try {
      expect(await ask(id)).toMatchObject({ body: { read: [{ id: LETTER }], check: { status: "compared", differ: [{ lines: [1] }] } } });
      const other = await draft([time(dana, 650)], SEED.matters.ridgewayAcquisition);
      expect((await ask(other)).body).toMatchObject({ check: { status: "empty" }, read: [] });
    } finally {
      await server("update public.agreements set matter_id = $2 where id = $1", [LETTER, contractDispute]);
    }
  });

  it("reads nothing for a client who declined AI, whoever asks", async () => {
    const id = await draft([time(dana, 650)]);
    await server("update public.clients set ai_consent = false where id = $1", [clients.bellhaven]);
    try {
      expect(await ask(id)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
      expect(asked).toEqual([]);
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [clients.bellhaven]);
    }
  });

  it("is off where its switch is off, from another site, and for one who stopped", async () => {
    const id = await draft([time(dana, 650)]);
    expect((await ask(id, { headers: { origin: "https://elsewhere.example" } })).status).toBe(403);
    expect((await ask(id, { signal: AbortSignal.abort() })).status).toBe(499);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect((await ask(id)).status).toBe(404);
    expect(asked).toEqual([]);
  });
});
