// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Billing runs on the server (M5, slice 5a): Sam bills the seeded firm's unbilled work, asks Dana about the matter she
 * leads, and finalizes his own. The database's rules are in packages/db/test/billing-runs.test.ts.
 */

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

const { approveInvoice, finalizeInvoice, requestInvoiceApproval, sendInvoice } = await import("@/app/(paper)/(app)/invoices/actions");
const { createBillingRun } = await import("@/app/(paper)/(app)/invoices/run-actions");
const { readInvoiceOn } = await import("./invoice");
const { hasBillingRuns, pastRunsOn, readBillingRunOn, runCandidatesOn } = await import("./runs");
const { billingTodayOn } = await import("./time");
const { asViewer } = await import("@/server/sql");

const firmId = SEED.firmId;
const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
let today = "";
const as = (who: keyof typeof people) => {
  member = people[who];
};
const ok = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r as Extract<T, { ok: true }>;
};
const key = () => crypto.randomUUID();
const candidates = (through = today) => asViewer((q, v) => runCandidatesOn(q, v.firm.id, through));
const readRun = async (id: string) => (await asViewer((q, v) => readBillingRunOn(q, v.firm.id, id)))!;
const past = () => asViewer((q, v) => pastRunsOn(q, v.firm.id));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-runs-"));
  vi.stubEnv("SPECTOR_DATA_DIR", dir);
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const of = async (id: string) => (await memberOf(db, id, firmId))!;
  people = { dana: await of(SEED.people.dana), sam: await of(SEED.people.sam), priya: await of(SEED.people.priya) };
  as("sam");
  today = await asViewer((q, v) => billingTodayOn(q, v.firm.id));
}, 180_000);

afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

describe("a billing run", () => {
  let run = "";

  it("lists each matter's unbilled work with its client and lead", async () => {
    as("sam");
    expect(await asViewer((q) => hasBillingRuns(q))).toBe(true);
    const found = await candidates();
    const dispute = found.find((c) => c.matterId === contractDispute)!;
    // 126, 48, 36, 90 and 72 minutes to charge, and 18 at no charge.
    expect(dispute).toMatchObject({ billsTime: true, minutes: 390, expenseCents: 10500, draftId: expect.any(String), closed: false });
    expect(dispute.items).toBe(8);
    expect(dispute.timeCents).toBeGreaterThan(0);
    // Sam isn't on the lease: it isn't listed for him, and is for Dana.
    expect(found.map((c) => c.matterId).sort()).toEqual([contractDispute, ridgewayAcquisition].sort());
    expect(await candidates("2020-01-31")).toEqual([]);
    as("dana");
    expect((await candidates()).find((c) => c.matterId === leaseRenewal)).toMatchObject({ minutes: 96, expenseCents: 3750 });
  });

  it("makes the drafts, and refuses what isn't a run", async () => {
    as("sam");
    const expected = (await candidates()).find((c) => c.matterId === contractDispute)!;
    expect(await createBillingRun({ key: key(), through: today, matters: [] })).toEqual({ ok: false, message: "Tick at least one matter." });
    expect(await createBillingRun({ key: key(), through: "2020-01-31", matters: [contractDispute] })).toMatchObject({ ok: false, message: expect.stringContaining("Nothing is left to bill") });
    expect(await createBillingRun({ key: key(), through: "2099-01-31", matters: [contractDispute] })).toEqual({ ok: false, message: "Choose today or an earlier day." });
    expect(await createBillingRun({ key: key(), through: today, matters: [contractDispute, key()] })).toMatchObject({ ok: false, message: expect.stringContaining("No drafts were made") });
    const input = { key: key(), through: today, matters: [contractDispute, ridgewayAcquisition] };
    run = ok(await createBillingRun(input)).id;
    expect(ok(await createBillingRun(input)).id).toBe(run);
    const made = await readRun(run);
    expect(made).toMatchObject({ throughDate: today, createdByName: "Sam Reyes" });
    expect(made.invoices).toHaveLength(2);
    const dispute = made.invoices.find((i) => i.matterId === contractDispute)!;
    expect(dispute).toMatchObject({ status: "draft", totalCents: expected.timeCents + expected.expenseCents, asked: false, sent: false, canSend: false, left: 0 });
    expect(await asViewer((q, v) => readInvoiceOn(q, v.firm.id, dispute.id))).toMatchObject({ billingRunId: run });
    expect((await past())[0]).toMatchObject({ id: run, invoices: 2, drafts: 2, totalCents: made.invoices.reduce((s, i) => s + i.totalCents, 0) });
    expect(await candidates()).toEqual([]);
  });

  it("says who each draft waits for: its lead attorney approves it, then anyone who bills finalizes it", async () => {
    as("sam");
    const led = (await readRun(run)).invoices;
    const theirs = led.find((i) => !i.canApprove)!;
    expect(theirs).toMatchObject({ approval: "waiting", canFinalize: false });
    expect(led.find((i) => i.id !== theirs.id)).toMatchObject({ canApprove: true, canFinalize: true });
    ok(await requestInvoiceApproval(theirs.id, theirs.version, ""));
    as("dana");
    const asked = (await readRun(run)).invoices.find((i) => i.id === theirs.id)!;
    expect(asked).toMatchObject({ asked: true, canApprove: true });
    ok(await approveInvoice(asked.id, asked.version));
    as("sam");
    const ready = (await readRun(run)).invoices.find((i) => i.id === theirs.id)!;
    expect(ready).toMatchObject({ approval: "approved", canFinalize: true });
    ok(await finalizeInvoice(ready.id, key(), ready.version));
    expect((await readRun(run)).invoices.find((i) => i.id === ready.id)).toMatchObject({ status: "open", canFinalize: false, canSend: true, sent: false });
    if (ready.hasRecipient) {
      ok(await sendInvoice(ready.id, ""));
      expect((await readRun(run)).invoices.find((i) => i.id === ready.id)).toMatchObject({ sent: true, queued: false });
    }
    expect((await past())[0]).toMatchObject({ invoices: 2, drafts: 1 });
  });

  it("counts work recorded after the run", async () => {
    await db.asMember(SEED.people.sam, (q) =>
      q.query("select public.time_entry_save(null, null, $1::jsonb)", [JSON.stringify({ matter_id: contractDispute, minutes: 30, narrative: "Recorded late", work_date: today })]),
    );
    as("sam");
    expect((await readRun(run)).invoices.find((i) => i.matterId === contractDispute)!.left).toBe(1);
  });

  it("isn't there for a paralegal", async () => {
    as("priya");
    expect(await candidates()).toEqual([]);
    expect(await asViewer((q, v) => readBillingRunOn(q, v.firm.id, run))).toBeNull();
    expect(await createBillingRun({ key: key(), through: today, matters: [leaseRenewal] })).toEqual({ ok: false, message: "Your role can't bill clients." });
  });
});
