import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { StructuredModel } from "@spector/brain";
import type { NarrativesAnswer } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY, namesDeclinedCopy } from "../ai/consent";

/**
 * A draft's descriptions, checked through the route (/api/billing/invoices/[id]/descriptions). Against a local Postgres
 * with the real migrations and the demo firm, answering from recordings: never a paid call. Dana owns the firm, Sam
 * leads the dispute and can't open Bellhaven's lease, and Priya is a paralegal, who sees no billing.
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
const { POST } = await import("@/app/api/billing/invoices/[id]/descriptions/route");
const { POST: CHECK } = await import("@/app/api/billing/time/check/route");

const ORIGIN = "http://localhost:3000";
const { firmId, clients } = SEED;
const { dana, sam } = SEED.people;
const { contractDispute, leaseRenewal } = SEED.matters;

let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};
const server = async <T>(sql: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T>(sql, params))).rows;
const asDana = async <T>(sql: string, params: unknown[] = []) => (await db.asMember(dana, (q) => q.query<T>(sql, params))).rows;

const time = (description: string, over: Record<string, unknown> = {}) => ({ kind: "time", entry_date: "2026-12-10", timekeeper_id: dana, description, minutes: 72, rate_cents: 65_000, ...over });
async function draft(lines: unknown[], matter: string = contractDispute): Promise<string> {
  const d = (await asDana<{ id: string }>("select id::text as id from public.invoice_create_draft($1)", [matter]))[0]!;
  await asDana("select public.invoice_save_draft($1, (select version from public.invoices where id = $1), $2::jsonb, $3::jsonb)", [d.id, JSON.stringify({ terms: "net_30", recipients: [] }), JSON.stringify(lines)]);
  return d.id;
}
const ask = async (id: string, body: unknown = {}, { headers = { origin: ORIGIN }, signal }: { headers?: Record<string, string>; signal?: AbortSignal } = {}) => {
  const res = await POST(new Request(`${ORIGIN}/api/billing/invoices/${id}/descriptions`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body), signal }), { params: Promise.resolve({ id }) } as never);
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Partial<NarrativesAnswer> & { error?: string } };
};
const logged = () => server<{ purpose: string; memberId: string; matterId: string | null; outcome: string }>(`select purpose, member_id as "memberId", matter_id as "matterId", outcome from public.ai_work_log where purpose = 'invoices_narratives' order by id desc`);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-invoice-words-"));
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

describe("a draft's descriptions", () => {
  it("come back with better words for the same work and what's left to the person, and nothing changes", async () => {
    const id = await draft([
      time("TC w/ OC re MTC"),
      { kind: "expense", description: "Attention to file", quantity: 1, unit_cents: 4_000 },
      time("Reviewed the motion to compel"),
      time("Researched force majeure under the lease, our weakest defense"),
      time("Drafted motion; call with client"),
      time("Attention to file"),
      time("Review lease"),
    ]);
    const lines = () => asDana("select l.*, i.version from public.invoice_lines l join public.invoices i on i.id = l.invoice_id where l.invoice_id = $1 order by l.position", [id]);
    const [was, before] = [await lines(), (await logged()).length];
    const { status, cache, body } = await ask(id);
    expect([status, cache]).toEqual([200, "private, no-store"]);
    const said = { words: null, dropped: false, block: false, vague: false, strategy: null };
    expect(body).toEqual({
      status: "read",
      // Counted as the draft's lines are, with the expense that isn't read.
      findings: [
        { ...said, n: 1, was: "TC w/ OC re MTC", words: "Telephone call with opposing counsel regarding motion to compel" },
        { ...said, n: 4, was: "Researched force majeure under the lease, our weakest defense", words: "Researched force majeure under the lease", strategy: ", our weakest defense" },
        { ...said, n: 5, was: "Drafted motion; call with client", block: true },
        { ...said, n: 6, was: "Attention to file", vague: true },
        // Recorded as "Reviewed and analyzed lease in preparation for trial".
        { ...said, n: 7, was: "Review lease", dropped: true },
      ],
      read: 6,
      after: null,
      left: 0,
    });
    expect(await lines()).toEqual(was);
    const rows = await logged();
    expect(rows).toHaveLength(before + 1);
    expect(rows[0]).toEqual({ purpose: "invoices_narratives", memberId: dana, matterId: contractDispute, outcome: "ok" });
  });

  it("gives the model the words, and no hours, day, person or rate", async () => {
    await ask(await draft([time("Read the bill of lading")]));
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("Read the bill of lading");
    expect(asked[0]).not.toMatch(/Dana|Okafor|Bellhaven|72|1\.2|650|2026/);
  });

  it("are read forty at a time, going on from the last one", async () => {
    const id = await draft(Array.from({ length: 43 }, (_, i) => time(i === 41 ? "Rev. stip. of dismissal" : "Reviewed exhibits")));
    expect((await ask(id)).body).toEqual({ status: "read", findings: [], read: 40, after: 40, left: 3 });
    expect((await ask(id, { after: 40 })).body).toMatchObject({ findings: [{ n: 42, words: "Reviewed stipulation of dismissal" }], read: 3, after: null, left: 0 });
    asked.length = 0;
    // Nothing past the last: it uses none of the day's questions.
    expect((await ask(id, { after: 43 })).body).toEqual({ status: "read", findings: [], read: 0, after: null, left: 0 });
    for (const after of [-1, 1.5, "40", null]) expect((await ask(id, { after })).status).toBe(400);
    expect(asked).toEqual([]);
  });

  it("aren't there for anyone who can't open the draft, nor once it's an invoice", async () => {
    const [lease, dispute] = [await draft([time("TC w/ OC re MTC")], leaseRenewal), await draft([time("TC w/ OC re MTC")])];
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

  it("aren't read for a client who declined AI, whoever asks", async () => {
    const id = await draft([time("TC w/ OC re MTC")]);
    await server("update public.clients set ai_consent = false where id = $1", [clients.bellhaven]);
    try {
      expect(await ask(id)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
      expect(asked).toEqual([]);
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [clients.bellhaven]);
    }
  });

  it("are off where the switch is off, from another site, and for one who stopped", async () => {
    const id = await draft([time("TC w/ OC re MTC")]);
    expect((await ask(id, {}, { headers: { origin: "https://elsewhere.example" } })).status).toBe(403);
    expect((await ask(id, {}, { signal: AbortSignal.abort() })).status).toBe(499);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect((await ask(id)).status).toBe(404);
    expect(asked).toEqual([]);
  });
});

describe("one time entry's narrative", () => {
  const check = async (body: unknown, { origin = ORIGIN, signal }: { origin?: string; signal?: AbortSignal } = {}) => {
    const res = await CHECK(new Request(`${ORIGIN}/api/billing/time/check`, { method: "POST", headers: { host: "localhost:3000", origin }, body: JSON.stringify(body), signal }));
    return { status: res.status, body: (await res.json()) as Partial<NarrativesAnswer> & { error?: string } };
  };

  it("is checked as it's typed, by whoever records time, and nothing is saved", async () => {
    const entries = () => server<{ n: number }>("select count(*)::int as n from public.time_entries");
    const was = await entries();
    as("priya");
    expect(await check({ matterId: contractDispute, words: " TC w/ OC re MTC " })).toEqual({
      status: 200,
      body: { status: "read", findings: [{ n: 1, was: "TC w/ OC re MTC", words: "Telephone call with opposing counsel regarding motion to compel", dropped: false, block: false, vague: false, strategy: null }], read: 1, after: null, left: 0 },
    });
    expect((await check({ matterId: contractDispute, words: "Reviewed exhibits" })).body.findings).toEqual([]);
    expect(await entries()).toEqual(was);
    expect((await logged())[0]).toEqual({ purpose: "invoices_narratives", memberId: SEED.people.priya, matterId: contractDispute, outcome: "ok" });
  });

  it("isn't read on a matter they can't open, for a client who declined AI, or without words", async () => {
    as("sam");
    expect(await check({ matterId: leaseRenewal, words: "TC w/ OC re MTC" })).toEqual({ status: 404, body: { error: "This matter isn't available." } });
    await server("update public.clients set ai_consent = false where id = $1", [clients.bellhaven]);
    try {
      expect(await check({ matterId: contractDispute, words: "TC w/ OC re MTC" })).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [clients.bellhaven]);
    }
    // Nor when what's typed names one, on anybody's matter.
    as("dana");
    await server("update public.clients set ai_consent = false where id = $1", [clients.ridgeway]);
    try {
      expect(await check({ matterId: contractDispute, words: "TC w/ Ridgeway Holdings LLC re MTC" })).toMatchObject({ status: 403, body: { error: namesDeclinedCopy("Ridgeway Holdings LLC") } });
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [clients.ridgeway]);
    }
    for (const body of [{ matterId: contractDispute, words: "  " }, { matterId: contractDispute, words: "x".repeat(2_001) }, { matterId: "", words: "Reviewed" }, { matterId: contractDispute, words: "Reviewed", hours: 2 }, null]) expect((await check(body)).status).toBe(400);
    as(null);
    expect((await check({ matterId: contractDispute, words: "Reviewed" })).status).toBe(401);
    expect(asked).toEqual([]);
  });

  it("is off where the switch is off, from another site, and for one who stopped", async () => {
    const body = { matterId: contractDispute, words: "TC w/ OC re MTC" };
    expect((await check(body, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await check(body, { signal: AbortSignal.abort() })).status).toBe(499);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect((await check(body)).status).toBe(404);
    expect(asked).toEqual([]);
  });
});
