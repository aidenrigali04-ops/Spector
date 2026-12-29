import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DraftInput } from "@/lib/billing";

/**
 * A matter's fee budget (M5, Slice 5c) as each person sets and reads it, and the notice its lead gets. Against a local
 * Postgres with the real migrations and the demo firm: Dana owns it, Sam leads the dispute and can't open Bellhaven's
 * lease, and Priya is a paralegal.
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
const { setMatterBudget } = await import("@/app/(paper)/(app)/invoices/budget-actions");
const { saveInvoiceDraft } = await import("@/app/(paper)/(app)/invoices/actions");
const { recordBilling } = await import("./record");
const { inbox, unreadCount } = await import("@/server/notifications");

const firmId = SEED.firmId;
const { contractDispute, leaseRenewal } = SEED.matters;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const budget = async (matter: string) => (await recordBilling("matter", matter))?.budget;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-budget-"));
  vi.stubEnv("SPECTOR_DATA_DIR", dir);
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const of = async (id: string) => (await memberOf(db, id, firmId))!;
  people = { dana: await of(SEED.people.dana), sam: await of(SEED.people.sam), priya: await of(SEED.people.priya) };
  await db.asServer((q) => q.query("select public.matter_budget($1)", [contractDispute]));
}, 180_000);
afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("a matter's fee budget", () => {
  it("is set, changed and removed, and an old page never undoes a newer one", async () => {
    as("dana");
    expect(await budget(leaseRenewal)).toMatchObject({ budgetCents: null, canSet: true });
    expect(await setMatterBudget({ matterId: leaseRenewal, cents: 50_000_00, was: null })).toEqual({ ok: true });
    expect(await budget(leaseRenewal)).toMatchObject({ budgetCents: 50_000_00, canSet: true });
    expect(await setMatterBudget({ matterId: leaseRenewal, cents: 1_00, was: null })).toEqual({
      ok: false,
      message: "Someone set this budget to $50,000.00 while this was open. Save again to change it.",
      now: 50_000_00,
    });
    expect(await setMatterBudget({ matterId: leaseRenewal, cents: null, was: 50_000_00 })).toEqual({ ok: true });
    expect(await setMatterBudget({ matterId: leaseRenewal, cents: 1_00, was: 50_000_00 })).toMatchObject({ ok: false, now: null });
    expect(await setMatterBudget({ matterId: leaseRenewal, cents: 0, was: null })).toMatchObject({ ok: false, message: "Enter an amount, like 20,000." });
  });

  it("isn't there for someone who can't open the matter or doesn't see billing", async () => {
    const gone = { ok: false, message: "This matter isn't there any more, or you can't see its billing." };
    as("sam");
    expect(await setMatterBudget({ matterId: leaseRenewal, cents: 5_00, was: null })).toEqual(gone);
    as("priya");
    expect(await setMatterBudget({ matterId: contractDispute, cents: 5_00, was: null })).toEqual(gone);
    expect(await budget(contractDispute)).toBeUndefined();
  });

  it("comes back with each save of a draft on the matter, and only where there is a budget", async () => {
    as("dana");
    const { usedCents, budgetCents } = (await budget(contractDispute))!;
    const draftOn = (matter: string) =>
      db.asMember(SEED.people.dana, (q) => q.query<{ id: string; version: number }>("select id::text as id, version from public.invoice_create_draft($1)", [matter])).then((r) => r.rows[0]!);
    const input = (cents: number): DraftInput => ({
      terms: "net_30",
      memo: "",
      footer: "",
      discount: null,
      recipients: [],
      lines: [{ kind: "flat_fee", entryDate: null, timekeeperId: null, description: "Closing binder", minutes: null, quantity: 1, rateCents: cents }],
    });
    const d = await draftOn(contractDispute);
    const first = await saveInvoiceDraft(d.id, d.version, input(1_000_00));
    expect(first).toMatchObject({ ok: true, budget: { budgetCents, usedCents: usedCents + 1_000_00 } });
    if (!first.ok) return;
    expect(await saveInvoiceDraft(d.id, first.version, input(250_00))).toMatchObject({ ok: true, budget: { usedCents: usedCents + 250_00 } });
    await db.asMember(SEED.people.dana, (q) => q.query("select public.invoice_delete_draft($1)", [d.id]));
    const other = await draftOn(leaseRenewal);
    expect(await saveInvoiceDraft(other.id, other.version, input(1_000_00))).toMatchObject({ ok: true, budget: null });
    await db.asMember(SEED.people.dana, (q) => q.query("select public.invoice_delete_draft($1)", [other.id]));
  });

  it("tells whoever leads the matter, who opens it from the notice", async () => {
    as("sam");
    const before = await unreadCount();
    as("dana");
    const { budgetCents, usedCents } = (await budget(contractDispute))!;
    expect(usedCents).toBeGreaterThan(0);
    // Set below what is used already: Dana sees that, and Sam is told.
    expect(await setMatterBudget({ matterId: contractDispute, cents: usedCents, was: budgetCents })).toEqual({ ok: true });
    as("sam");
    expect(await unreadCount()).toBe(before + 1);
    const [first] = await inbox({ unread: true });
    expect(first).toMatchObject({ kind: "budget", budget: { mark: 100 }, count: 1, recordName: "Bellhaven contract dispute", href: `/matters/${contractDispute}` });
  });
});
