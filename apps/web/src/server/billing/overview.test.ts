// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/** The billing Overview's figures (M5, slice 5b), against invoices whose sums are known, and as different people see them. */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return {
    ...actual,
    currentMember: async () => member,
    requireMember: async () => {
      if (!member) throw new Error("redirect:/sign-in");
      return member;
    },
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { advanceBillingClock } = await import("@/app/(paper)/(app)/invoices/payments/actions");
const { readOverviewOn } = await import("./overview");
const { runCandidatesOn } = await import("./runs");
const { asViewer } = await import("@/server/sql");

const firmId = SEED.firmId;
const { contractDispute, leaseRenewal } = SEED.matters;
const { dana, sam, priya } = SEED.people;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const key = () => crypto.randomUUID();
const overview = () => asViewer((q, v) => readOverviewOn(q, v.firm.id, "months12"));
const owed = (o: Awaited<ReturnType<typeof overview>>) => Object.values(o.aging).reduce((s, a) => s + a.cents, 0);
const today = async () => (await db.asMember(dana, (q) => q.query<{ d: string }>("select private.billing_today($1)::text as d", [firmId]))).rows[0]!.d;

/** An invoice on a matter, finalized today on the billing clock, due in 30 days. */
async function invoice(matter: string, lines: object[], discount: object | null = null): Promise<string> {
  return db.asMember(dana, async (q) => {
    const d = (await q.query<{ id: string; version: number }>("select id::text as id, version from public.invoice_create_draft($1)", [matter])).rows[0]!;
    await q.query("select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [d.id, d.version, JSON.stringify({ terms: "net_30", discount }), JSON.stringify(lines)]);
    await q.query("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [d.id, key()]);
    return d.id;
  });
}
const pay = (id: string, cents: number, destination: "operating" | "trust" = "operating") =>
  db.asMember(dana, async (q) =>
    q.query("select public.payment_record($1, $2, $3::jsonb)", [id, key(), JSON.stringify({ method: "check", amount_cents: cents, destination, received_on: await todayOn(q), reference: "1001" })]),
  );
const todayOn = async (q: { query: <T>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }> }) => (await q.query<{ d: string }>("select private.billing_today($1)::text as d", [firmId])).rows[0]!.d;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-overview-"));
  vi.stubEnv("SPECTOR_DATA_DIR", dir);
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const of = async (id: string) => (await memberOf(db, id, firmId))!;
  people = { dana: await of(dana), sam: await of(sam), priya: await of(priya) };
}, 180_000);

afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

describe("the billing overview", () => {
  it("says how much of the work's worth was billed, and how much of that was collected", async () => {
    as("sam");
    const lead = (o: Awaited<ReturnType<typeof overview>>) => o.byLead.find((r) => r.key === sam) ?? { workedCents: 0, timeBilledCents: 0, invoicedCents: 0, collectedCents: 0 };
    const before = await overview();
    const worked = (
      await db.asMember(dana, (q) =>
        q.query<{ id: string }>("select id::text as id from public.time_entry_save(null, null, $1::jsonb)", [
          JSON.stringify({ matter_id: contractDispute, minutes: 60, rate_cents: 40000, narrative: "Drafted the reply", timekeeper_id: sam }),
        ]),
      )
    ).rows[0]!.id;
    // $400.00 of time written down to $300.00, and a $600.00 fee, less 10%: $810.00.
    const id = await invoice(
      contractDispute,
      [
        { kind: "time", minutes: 60, rate_cents: 40000, description: "Drafted the reply", timekeeper_id: sam, time_entry_id: worked, write_down_cents: 10000, adjust_note: "Courtesy" },
        { kind: "flat_fee", quantity: 1, rate_cents: 60000, description: "Filing" },
      ],
      { kind: "percent", value: 1000 },
    );
    await pay(id, 50000);
    const after = await overview();
    const change = (k: "workedCents" | "timeBilledCents" | "invoicedCents" | "collectedCents") => lead(after)[k] - lead(before)[k];
    expect([change("workedCents"), change("timeBilledCents"), change("invoicedCents"), change("collectedCents")]).toEqual([40000, 27000, 81000, 50000]);
    expect(owed(after) - owed(before)).toBe(31000);
    expect(after.collected).toHaveLength(12);
    expect(after.collected.at(-1)!.month).toBe((await today()).slice(0, 7));
    expect(after.collected.at(-1)!.cents - before.collected.at(-1)!.cents).toBe(50000);
    // The same invoices, grouped the other way, come to the same.
    const total = (rows: typeof after.byLead) => rows.reduce((s, r) => s + r.invoicedCents, 0);
    expect(total(after.byArea)).toBe(total(after.byLead));
  });

  it("values time recorded with no rate at what its invoice says", async () => {
    as("dana");
    const all = (o: Awaited<ReturnType<typeof overview>>) => o.byLead.reduce((s, r) => ({ worked: s.worked + r.workedCents, billed: s.billed + r.timeBilledCents }), { worked: 0, billed: 0 });
    const before = all(await overview());
    const entry = (
      await db.asMember(dana, (q) =>
        q.query<{ id: string }>("select id::text as id from public.time_entry_save(null, null, $1::jsonb)", [
          JSON.stringify({ matter_id: contractDispute, minutes: 120, rate_cents: 0, narrative: "Before the rates were set", timekeeper_id: sam }),
        ]),
      )
    ).rows[0]!.id;
    await invoice(contractDispute, [{ kind: "time", minutes: 120, rate_cents: 40000, description: "Before the rates were set", timekeeper_id: sam, time_entry_id: entry }]);
    const after = all(await overview());
    expect([after.worked - before.worked, after.billed - before.billed]).toEqual([80000, 80000]);
  });

  it("keeps an invoice's worked value when the firm changes how it rounds time", async () => {
    as("dana");
    const worked = (o: Awaited<ReturnType<typeof overview>>) => o.byLead.reduce((s, r) => s + r.workedCents, 0);
    const round = (minutes: number) => db.asMember(dana, (q) => q.query("select public.billing_settings_set($1, $2::jsonb)", [firmId, JSON.stringify({ time_increment_minutes: minutes })]));
    const entry = (
      await db.asMember(dana, (q) =>
        q.query<{ id: string }>("select id::text as id from public.time_entry_save(null, null, $1::jsonb)", [
          JSON.stringify({ matter_id: contractDispute, minutes: 20, rate_cents: 60000, narrative: "A short call", timekeeper_id: sam }),
        ]),
      )
    ).rows[0]!.id;
    await invoice(contractDispute, [{ kind: "time", minutes: 20, rate_cents: 60000, description: "A short call", timekeeper_id: sam, time_entry_id: entry }]);
    const before = worked(await overview());
    await round(15);
    expect(worked(await overview())).toBe(before);
    await round(6);
  });

  it("doesn't call money put into trust collected", async () => {
    as("dana");
    const before = await overview();
    await pay(await invoice(contractDispute, [{ kind: "flat_fee", quantity: 1, rate_cents: 20000, description: "Advance" }]), 20000, "trust");
    const after = await overview();
    expect(after.collected.at(-1)!.cents).toBe(before.collected.at(-1)!.cents);
  });

  it("ages what is owed from its due date, by client", async () => {
    as("dana");
    await invoice(contractDispute, [{ kind: "flat_fee", quantity: 1, rate_cents: 12300, description: "Aging" }]);
    const before = await overview();
    const later = new Date(Date.parse(`${await today()}T00:00:00Z`) + 45 * 86_400_000).toISOString().slice(0, 10);
    expect(await advanceBillingClock({ to: later })).toMatchObject({ ok: true });
    const after = await overview();
    // Due in 30 days, 45 days on: 15 days past due.
    expect(after.aging.d1_30.cents).toBeGreaterThanOrEqual(12300);
    expect(owed(after)).toBe(owed(before));
    expect(after.owing.reduce((s, c) => s + c.totalCents, 0)).toBe(owed(after));
    for (const c of after.owing) expect(Object.values(c.cents).reduce((s, n) => s + n, 0)).toBe(c.totalCents);
    expect(after.owingClients).toBe(after.owing.length);
  });

  it("counts the unbilled work a run would bill", async () => {
    as("dana");
    const day = await today();
    const o = await overview();
    const candidates = await asViewer((q, v) => runCandidatesOn(q, v.firm.id, day));
    expect(Object.values(o.unbilled!).reduce((s, w) => s + w.cents, 0)).toBe(candidates.reduce((s, c) => s + c.timeCents + c.expenseCents, 0));
    expect(o.unbilled!.w31_60.cents).toBeGreaterThan(0);
  });

  it("is of the matters each person can open", async () => {
    as("sam");
    const before = await overview();
    await pay(await invoice(leaseRenewal, [{ kind: "flat_fee", quantity: 1, rate_cents: 77700, description: "Lease" }]), 7700);
    expect(await overview()).toEqual(before);
    as("dana");
    expect((await overview()).aging.current.cents).toBeGreaterThanOrEqual(70000);
    as("priya");
    const hers = await overview();
    expect([owed(hers), hers.owing.length, hers.byLead.length, hers.byArea.length]).toEqual([0, 0, 0, 0]);
    expect(hers.collected.every((m) => m.cents === 0)).toBe(true);
    expect(Object.values(hers.unbilled!).every((w) => w.items === 0)).toBe(true);
  });
});
