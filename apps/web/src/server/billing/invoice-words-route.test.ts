import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { StructuredModel } from "@spector/brain";
import type { ReadInvoiceWords } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * An invoice in words, through the route (/api/billing/invoices/words) and the action that makes the draft. Against a
 * local Postgres with the real migrations and the demo firm, answering from the recordings or from what a test says:
 * never a paid call. Dana can open every matter, Sam can't open the lease renewal, and Priya doesn't see billing.
 */
let db: LocalDb;
let member: MemberRow | null = null;
/** What the model was given, call by call. */
const asked: string[] = [];
let answers: StructuredModel["generate"] | null = null;
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({ ...(await importActual<typeof import("@/lib/member")>()), currentMember: async () => member, requireMember: async () => member }));
vi.mock("@spector/brain", async (importActual) => {
  const actual = await importActual<typeof import("@spector/brain")>();
  return {
    ...actual,
    invoicesFixtureModel: (): StructuredModel => {
      const model = actual.invoicesFixtureModel();
      return {
        generate: async (req) => {
          asked.push(JSON.stringify(req.user));
          return answers ? answers(req) : model.generate(req);
        },
      };
    },
  };
});
const { POST } = await import("@/app/api/billing/invoices/words/route");
const { createInvoiceFromWords } = await import("@/app/(paper)/(app)/invoices/in-words-actions");
const { finalizeInvoice, voidInvoice } = await import("@/app/(paper)/(app)/invoices/actions");

const ORIGIN = "http://localhost:3000";
const { firmId } = SEED;
const { dana, sam, priya } = SEED.people;
const { contractDispute: dispute, leaseRenewal: lease } = SEED.matters;
const RECORDED = "Bill Bellhaven for the contract dispute, net 15, with 10% off, and leave out the shipping records";
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const invoices = async () => (await server<{ n: number }>("select count(*)::int as n from public.invoices"))[0]!.n;

const post = async (body: unknown, { headers = { origin: ORIGIN }, signal }: { headers?: Record<string, string>; signal?: AbortSignal } = {}) => {
  const res = await POST(new Request(`${ORIGIN}/api/billing/invoices/words`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body), signal }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as ReadInvoiceWords & { error?: string } };
};
const ask = (words: string, matterId: string | null = null) => post({ words, matterId });
const read = async (words: string, matterId: string | null = null) => {
  const { status, body } = await ask(words, matterId);
  expect([status, body.error, body.status]).toEqual([200, undefined, "read"]);
  return body as Extract<ReadInvoiceWords, { status: "read" }>;
};
/** The model takes the words as nothing but these parts. */
const parts = (over: object) => {
  answers = async () => ({ data: { invoice: true, about: [], work: "all", days: null, choices: [], fees: [], due: null, discount: null, memo: null, ...over } }) as never;
};
const NOTHING = { work: [], free: [], fees: [], terms: null, discount: null, memo: null };
const lines = (id: string) =>
  server<{ kind: string; description: string; cents: number; minutes: number | null; rate: number; noCharge: boolean; entry: string | null; expense: string | null }>(
    `select kind::text as kind, description, amount_cents::int as cents, minutes, rate_cents::int as rate, no_charge as "noCharge", time_entry_id::text as entry, expense_id::text as expense
     from public.invoice_lines where invoice_id = $1 order by position`,
    [id],
  );

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-invoice-words-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const who = async (id: string) => (await memberOf(db, id, firmId))!;
  people = { dana: await who(dana), sam: await who(sam), priya: await who(priya) };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  asked.length = 0;
  answers = null;
  as("dana");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("reading an invoice in words", () => {
  it("says what the draft would have, in one call about that matter, and makes nothing", async () => {
    const before = await invoices();
    const { cache } = await ask(RECORDED);
    expect(cache).toBe("private, no-store");
    const { matter, invoice, billsTime } = await read(RECORDED);
    expect([matter.id, billsTime]).toEqual([dispute, true]);
    const words = invoice.work.map((w) => w.words);
    expect(words).toContain("Drafted opposition to the motion to compel");
    expect(words).toContain("Motion filing fee");
    expect(words.join()).not.toMatch(/shipping records|training/i);
    // At no charge as it was recorded.
    expect(invoice.work.find((w) => /Courtesy call/.test(w.words))).toMatchObject({ noCharge: true, cents: 0 });
    expect(invoice).toMatchObject({ terms: "net_15", discount: { kind: "percent", basisPoints: 1000 }, memo: null, fees: [], free: [], stays: 1, choices: [{ what: "leave_out", work: [{ words: "Indexed the produced shipping records" }] }] });
    expect(asked).toHaveLength(2);
    expect(asked[0]).toContain("Drafted opposition to the motion to compel");
    // The model has no ids, rates or amounts.
    expect(asked[0]).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-|\$\d/i);
    expect(await invoices()).toBe(before);
    expect(await server("select distinct member_id::text as who, matter_id::text as matter, outcome from public.ai_work_log where purpose = 'invoices_draft'")).toEqual([{ who: dana, matter: dispute, outcome: "ok" }]);
  });

  it("asks which matter when the words fit two or none, with no call", async () => {
    const two = await ask("Bill Bellhaven for everything");
    expect(two.body).toMatchObject({ status: "which" });
    expect((two.body as { matters: { id: string }[] }).matters.map((m) => m.id).toSorted()).toEqual([dispute, lease].toSorted());
    expect((await ask("Bill Quillfeather for June")).body).toEqual({ status: "which", matters: [] });
    expect(asked).toEqual([]);
    parts({ about: ["Bellhaven"] });
    expect((await read("Bill Bellhaven for everything", lease)).matter.id).toBe(lease);
  });

  it("never names a matter the person can't open", async () => {
    as("sam");
    parts({ about: ["Bellhaven"] });
    expect((await read("Bill Bellhaven for everything")).matter.id).toBe(dispute);
    asked.length = 0;
    const said = await ask("Bill Bellhaven for the lease renewal", lease);
    const none = await ask("Bill Bellhaven for the lease renewal", "00000000-0000-4000-8000-000000000000");
    expect([said.status, said.body]).toEqual([404, none.body]);
    expect(JSON.stringify((await ask("Bill the lease renewal")).body)).not.toContain(lease);
    expect(asked).toEqual([]);
  });

  it("bills the matter that was chosen, and says when the words sound like another", async () => {
    parts({ about: ["the contract dispute"] });
    const { matter, invoice } = await read("Bill Bellhaven for the contract dispute", lease);
    expect(matter.id).toBe(lease);
    expect(invoice.notes[0]).toMatch(/^Your words sound like .*contract dispute.*\. This is for .*lease renewal.*, the matter you chose\.$/i);
    expect((await read("Bill Bellhaven for the contract dispute", dispute)).invoice.notes).toEqual([]);
  });

  it("isn't open to someone who doesn't see billing, or to no one", async () => {
    as("priya");
    expect((await ask(RECORDED)).status).toBe(404);
    as(null);
    expect((await ask(RECORDED)).status).toBe(401);
    expect(asked).toEqual([]);
  });

  it("isn't there while it's off, from another site, or for something that isn't a request", async () => {
    const good = { words: RECORDED, matterId: null };
    expect((await post(good, { headers: { origin: "https://elsewhere.example" } })).status).toBe(403);
    for (const bad of ["{", { ...good, words: " " }, { ...good, words: "a".repeat(801) }, { ...good, matterId: "the lease" }, { words: RECORDED }, { ...good, send: true }]) expect((await post(bad)).status).toBe(400);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    vi.stubEnv("SPECTOR_AI_FEATURES", "invoices-time");
    expect((await post(good)).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it("isn't asked about a client who said no to AI, chosen or named", async () => {
    const client = (await server<{ id: string }>("select client_id::text as id from public.matters where id = $1", [dispute]))[0]!.id;
    await server("update public.clients set ai_consent = false where id = $1", [client]);
    const named = await ask(RECORDED);
    const chosen = await ask("Everything, net 15", dispute);
    await server("update public.clients set ai_consent = null where id = $1", [client]);
    expect(named).toMatchObject({ status: 403, body: { error: expect.stringMatching(/declined AI use/) } });
    expect(chosen.status).toBe(403);
    expect(asked).toEqual([]);
  });

  it("says when it isn't an invoice, and when it couldn't, with nothing of why", async () => {
    expect((await ask("How much does Bellhaven owe on the contract dispute?")).body).toEqual({ status: "not_an_invoice" });
    const { BrainError } = await import("@spector/brain");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    answers = async () => {
      throw new BrainError("secret", "refusal");
    };
    expect((await ask(RECORDED)).body).toEqual({ status: "refused" });
    answers = async () => {
      throw new Error("Asked about the shipping records.");
    };
    const failed = await ask(RECORDED);
    expect(failed.status).toBeGreaterThanOrEqual(500);
    expect(JSON.stringify([failed.body, quiet.mock.calls])).not.toContain("shipping");
    asked.length = 0;
    const gone = new AbortController();
    gone.abort();
    expect((await post({ words: RECORDED, matterId: null }, { signal: gone.signal })).status).toBe(499);
    expect(asked).toEqual([]);
  });
});

describe("making the draft", () => {
  it("puts the work on it as it was recorded, with what was said and the firm's own for the rest", async () => {
    const { invoice } = await read(RECORDED);
    const gift = invoice.work.find((w) => /Call with/.test(w.words))!;
    const made = await createInvoiceFromWords(dispute, { ...NOTHING, work: invoice.work.map((w) => w.id), free: [gift.id], fees: [{ kind: "flat_fee", words: "Lease review", cents: 250_000 }, { kind: "expense", words: "Filing fee", cents: 40_000 }], terms: invoice.terms, discount: invoice.discount });
    expect(made).toMatchObject({ ok: true });
    const id = (made as { id: string }).id;
    const got = await lines(id);
    expect(got[0]).toMatchObject({ kind: "flat_fee", description: "Lease review", cents: 250_000 });
    expect(got.at(-1)).toMatchObject({ kind: "expense", description: "Filing fee", cents: 40_000, expense: null });
    expect(got.slice(1, -1).map((l) => [l.entry ?? l.expense, l.description, l.cents])).toEqual(invoice.work.map((w) => [w.id, w.words, w.id === gift.id ? 0 : w.cents]));
    expect(got.find((l) => l.entry === gift.id)).toMatchObject({ noCharge: true });
    const recorded = await server<{ id: string; minutes: number; rate: number }>("select id::text as id, minutes, rate_cents::int as rate from public.time_entries where id = any($1::uuid[])", [got.flatMap((l) => l.entry ?? [])]);
    for (const l of got.filter((x) => x.entry)) expect(recorded.find((e) => e.id === l.entry)).toEqual({ id: l.entry, minutes: l.minutes, rate: l.rate });
    const [draft] = await server<Record<string, unknown>>("select status::text as status, terms, discount_kind as kind, discount_value::int as value, memo is not distinct from (select b.memo from public.billing_settings b where b.workspace_id = i.workspace_id) as own, number from public.invoices i where id = $1", [id]);
    expect(draft).toEqual({ status: "draft", terms: "net_15", kind: "percent", value: 1000, own: true, number: null });

    // It's on a draft now: read again there's none of it, and the draft is named.
    parts({ about: ["the contract dispute"] });
    const again = await read("Bill Bellhaven for the contract dispute");
    expect(again.draftId).toBe(id);
    expect(again.invoice.work.map((w) => w.words)).toEqual(["Indexed the produced shipping records"]);

    // And asked for twice, the second makes nothing.
    const before = await invoices();
    expect(await createInvoiceFromWords(dispute, { ...NOTHING, work: [invoice.work[0]!.id] })).toEqual({ ok: false, message: "Some of this work was billed or changed meanwhile. Read it again." });
    expect(await invoices()).toBe(before);
  });

  it("says a cost is on another draft, then on the invoice it went out on, and not once that's void", async () => {
    const id = ((await createInvoiceFromWords(lease, { ...NOTHING, fees: [{ kind: "expense", words: "Courier to the county clerk", cents: 6_150 }] })) as { id: string }).id;
    parts({ about: ["the lease renewal"], work: "none", fees: [{ words: "the courier", amount: "$61.50", fee: null }] });
    const said = async () => {
      const { invoice } = await read("Bill Bellhaven for the lease renewal, $61.50 for the courier", lease);
      expect(invoice.fees).toMatchObject([{ words: "Courier", cents: 6_150 }]);
      return invoice.notes;
    };
    expect(await said()).toEqual(["An expense of $61.50 (“Courier to the county clerk”) is already on another draft, so “Courier” may be billed twice."]);
    const [draft] = await server<{ version: number }>("select version::int as version from public.invoices where id = $1", [id]);
    const { number } = (await finalizeInvoice(id, crypto.randomUUID(), draft!.version)) as { number: string };
    expect(number).toBeTruthy();
    expect(await said()).toEqual([`An expense of $61.50 (“Courier to the county clerk”) is already on invoice ${number}, so “Courier” may be billed twice.`]);
    expect(await voidInvoice(id, "Billed to the wrong matter")).toMatchObject({ ok: true });
    expect(await said()).toEqual([]);
  });

  it("leaves the firm's own terms when none were said", async () => {
    const made = await createInvoiceFromWords(lease, { ...NOTHING, memo: "Thank you for your patience." });
    const [draft] = await server<Record<string, unknown>>("select i.terms = coalesce(b.default_terms, 'net_30') as own, i.memo, i.discount_kind as kind from public.invoices i left join public.billing_settings b on b.workspace_id = i.workspace_id where i.id = $1", [(made as { id: string }).id]);
    expect(draft).toEqual({ own: true, memo: "Thank you for your patience.", kind: null });
  });

  it("refuses another matter's work, a matter that can't be billed, and what isn't a draft", async () => {
    const before = await invoices();
    const [entry] = await server<{ id: string }>("select id::text as id from public.time_entries where matter_id = $1 and billable = 'billable' limit 1", [dispute]);
    expect(await createInvoiceFromWords(lease, { ...NOTHING, work: [entry!.id] })).toMatchObject({ ok: false });
    as("sam");
    expect(await createInvoiceFromWords(lease, NOTHING)).toEqual({ ok: false, message: "This matter wasn't found, or you can't bill on it." });
    as("priya");
    expect(await createInvoiceFromWords(dispute, NOTHING)).toMatchObject({ ok: false });
    as("dana");
    for (const bad of [{ ...NOTHING, terms: "net_7" }, { ...NOTHING, discount: { kind: "percent" as const, basisPoints: 10_001 } }, { ...NOTHING, fees: [{ kind: "flat_fee" as const, words: "Review", cents: -5 }] }, { ...NOTHING, status: "open" }]) {
      expect(await createInvoiceFromWords(dispute, bad)).toMatchObject({ ok: false, message: "Something here isn't valid. Read it again." });
    }
    expect(await createInvoiceFromWords("the lease", NOTHING)).toMatchObject({ ok: false });
    expect(await invoices()).toBe(before);
  });
});
