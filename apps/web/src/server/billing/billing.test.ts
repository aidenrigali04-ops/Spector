// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULT_INVOICE_QUERY, type InvoiceQuery } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { DraftInput } from "@/lib/billing";

/**
 * Invoices on the server (M5, slice 1): the list with its tab totals, one invoice, and what a person does to one,
 * against a local Postgres with the real migrations and the seeded firm (Marrow & Lisle). Dana owns the firm; Sam
 * is an attorney who leads the contract dispute and is on the walled Ridgeway acquisition, not on the lease;
 * Priya is a paralegal, who sees no billing.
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

const actions = await import("@/app/(paper)/(app)/invoices/actions");
const { billableMattersOn, invoiceFilterChoicesOn, readInvoicesOn, seesBillingOn } = await import("./invoices");
const { readInvoiceOn } = await import("./invoice");
const { invoicePdfPath, storedInvoicePdf } = await import("./pdf");
const { asViewer } = await import("@/server/sql");

const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;
const ridgeway = SEED.matters.ridgewayAcquisition;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};

const list = (query: Partial<InvoiceQuery> = {}) => asViewer((q, v) => readInvoicesOn(q, v.firm.id, v.firm.timezone, { ...DEFAULT_INVOICE_QUERY, ...query }));
const read = (id: string) => asViewer((q, v) => readInvoiceOn(q, v.firm.id, id));
const tab = (l: Awaited<ReturnType<typeof list>>, name: string) => l.tabs.find((t) => t.tab === name)!;
const input = (over: Partial<DraftInput> = {}): DraftInput => ({
  terms: "net_30",
  memo: "",
  footer: "",
  discount: null,
  recipients: [{ kind: "to", name: "Marcus Hale", email: "marcus.hale@example.com" }],
  lines: [{ kind: "time", entryDate: "2026-01-05", timekeeperId: sam, description: "Draft the release", minutes: 90, quantity: null, rateCents: 47500 }],
  ...over,
});
const ok = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r as Extract<T, { ok: true }>;
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-billing-"));
  vi.stubEnv("SPECTOR_DATA_DIR", dir);
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = {
    dana: (await memberOf(db, dana, firmId))!,
    sam: (await memberOf(db, sam, firmId))!,
    priya: (await memberOf(db, priya, firmId))!,
  };
}, 180_000);

afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

describe("the list", () => {
  it("each tab's count and total are the seeded ones, and the tab shows that many rows", async () => {
    as("dana");
    const all = await list();
    expect(all.total).toBe(12);
    expect(all.rows).toHaveLength(12);
    expect(all.tabs).toEqual([
      { tab: "all", count: 12, cents: null },
      { tab: "draft", count: 2, cents: 387500 },
      { tab: "outstanding", count: 4, cents: 5641760 },
      { tab: "past_due", count: 2, cents: 1065510 },
      { tab: "paid", count: 4, cents: 1329850 },
    ]);
    for (const t of ["draft", "outstanding", "past_due", "paid"] as const) {
      const l = await list({ tab: t });
      expect(l.rows, t).toHaveLength(tab(all, t).count);
      expect(l.total, t).toBe(tab(all, t).count);
    }
    // 17 between midnight UTC and midnight in New York: the seed counts from the UTC day, the list from the firm's.
    expect((await list({ tab: "past_due" })).rows.every((r) => r.status === "past_due" && (r.daysPastDue === 18 || r.daysPastDue === 17))).toBe(true);
  });

  it("is newest first, and sorts by amount, due date and number", async () => {
    as("dana");
    const newest = (await list()).rows;
    expect(newest.map((r) => r.createdAt)).toEqual([...newest.map((r) => r.createdAt)].sort().reverse());
    expect(newest[0]!.number).toBeNull();
    const byAmount = (await list({ sort: "amount_desc" })).rows.map((r) => r.totalCents);
    expect(byAmount).toEqual([...byAmount].sort((a, b) => b - a));
    expect(byAmount[0]).toBe(4261250);
    const byNumber = (await list({ sort: "number_asc" })).rows.map((r) => r.number);
    expect(byNumber[0]).toMatch(/-0137$/);
    expect(byNumber.slice(-2)).toEqual([null, null]);
    const byDue = (await list({ sort: "due_asc" })).rows.map((r) => r.dueOn).filter((d) => d !== null);
    expect(byDue).toEqual([...byDue].sort());
  });

  it("search finds an invoice by number, client or matter, and treats % and _ as text", async () => {
    as("dana");
    expect((await list({ search: "0137" })).rows).toHaveLength(1);
    expect((await list({ search: "ridgeway holdings" })).rows).toHaveLength(3);
    expect((await list({ search: "lease renewal" })).rows).toHaveLength(4);
    expect((await list({ search: "%" })).rows).toHaveLength(0);
    expect((await list({ search: "_" })).rows).toHaveLength(0);
  });

  it("filters combine, and the tab totals are counted under them", async () => {
    as("dana");
    const bellhaven = await list({ clientId: SEED.clients.bellhaven });
    expect(bellhaven.total).toBe(9);
    const onLease = await list({ clientId: SEED.clients.bellhaven, matterId: lease });
    expect(onLease.total).toBe(4);
    expect(tab(onLease, "past_due")).toEqual({ tab: "past_due", count: 1, cents: 202010 });
    const big = await list({ amountMinCents: 1000000 });
    expect(big.rows.map((r) => r.totalCents).sort((a, b) => a - b)).toEqual([1363500, 4261250]);
    expect((await list({ amountMinCents: 1000000, matterId: dispute })).rows).toHaveLength(1);
    const today = new Date().toISOString().slice(0, 10);
    expect((await list({ dueTo: today, tab: "outstanding" })).rows).toHaveLength(2);
    expect((await list({ createdFrom: "2999-01-01" })).rows).toHaveLength(0);
    expect((await list({ createdFrom: "2999-01-01" })).any).toBe(true);
  });

  it("a page past the end shows the last page", async () => {
    as("dana");
    const l = await list({ page: 40 });
    expect(l).toMatchObject({ page: 1, pageCount: 1 });
    expect(l.rows).toHaveLength(12);
  });

  it("an attorney sees the invoices on his matters only", async () => {
    as("sam");
    const l = await list();
    expect(l.total).toBe(8);
    expect(l.rows.some((r) => r.matterId === lease)).toBe(false);
    expect(l.rows.filter((r) => r.matterId === ridgeway)).toHaveLength(3);
    const choices = await asViewer((q, v) => invoiceFilterChoicesOn(q, v.firm.id));
    expect(choices.matters.map((m) => m.id).sort()).toEqual([dispute, ridgeway].sort());
  });

  it("a paralegal sees no billing: no rows, no totals, no choices", async () => {
    as("priya");
    expect(await asViewer((q, v) => seesBillingOn(q, v.firm.id))).toBe(false);
    const l = await list();
    expect(l).toMatchObject({ rows: [], total: 0, any: false });
    expect(l.tabs.every((t) => t.count === 0 && (t.cents ?? 0) === 0)).toBe(true);
    expect(await asViewer((q, v) => invoiceFilterChoicesOn(q, v.firm.id))).toEqual({ clients: [], matters: [] });
    as("dana");
    expect(await asViewer((q, v) => seesBillingOn(q, v.firm.id))).toBe(true);
    expect((await asViewer((q, v) => billableMattersOn(q, v.firm.id))).length).toBe(3);
  });
});

describe("one invoice", () => {
  it("reads its lines, recipients, timeline and who may finalize it", async () => {
    as("dana");
    const row = (await list({ search: "0137" })).rows[0]!;
    const inv = (await read(row.id))!;
    expect(inv).toMatchObject({ status: "paid", displayStatus: "paid", totalCents: 267100, amountDueCents: 0, clientName: "Bellhaven Marine Supply Inc.", leadName: "Sam Reyes", terms: "net_30" });
    expect(inv.lines).toHaveLength(5);
    expect(inv.lines[0]).toMatchObject({ kind: "time", timekeeperName: "Sam Reyes", minutes: 150, rateCents: 47500, amountCents: 118750 });
    expect(inv.recipients).toEqual([{ kind: "to", name: "Marcus Hale", email: "marcus.hale@example.com" }]);
    expect(inv.events.map((e) => e.type)).toEqual(["created", "edited", "finalized", "payment_recorded"]);
    expect(inv.events[2]).toMatchObject({ actorName: "Sam Reyes" });
    expect(inv.firm).toMatchObject({ name: "Marrow & Lisle LLP", timeIncrementMinutes: 6 });
  });

  it("a walled or billing-closed invoice reads as a missing one", async () => {
    as("dana");
    const walled = (await list({ matterId: ridgeway })).rows[0]!.id;
    const onLease = (await list({ matterId: lease })).rows[0]!.id;
    expect(await read(walled)).not.toBeNull();
    as("priya");
    expect(await read(walled)).toBeNull();
    expect(await read(onLease)).toBeNull();
    as("sam");
    expect(await read(walled)).not.toBeNull();
    expect(await read(onLease)).toBeNull();
    expect(await read("not-an-id")).toBeNull();
  });
});

describe("what a person does", () => {
  it("starts a draft, saves it with the database's totals, and a stale save changes nothing", async () => {
    as("sam");
    const made = ok(await actions.createInvoiceDraft(dispute));
    const first = (await read(made.id))!;
    expect(first).toMatchObject({ status: "draft", number: null, version: 1, canFinalize: true, memo: "Thank you for your business." });
    const saved = ok(await actions.saveInvoiceDraft(made.id, first.version, input({ discount: { kind: "percent", basisPoints: 1000 } })));
    expect(saved).toMatchObject({ version: 2, lineAmounts: [71250], subtotalCents: 71250, discountCents: 7125, totalCents: 64125 });
    const stale = await actions.saveInvoiceDraft(made.id, first.version, input({ memo: "From the other tab" }));
    expect(stale).toMatchObject({ ok: false, stale: true });
    expect((await read(made.id))!).toMatchObject({ version: 2, memo: null, totalCents: 64125 });
    expect(ok(await actions.deleteInvoiceDraft(made.id))).toEqual({ ok: true });
    expect(await read(made.id)).toBeNull();
  });

  it("refuses what isn't valid, in words", async () => {
    as("sam");
    const made = ok(await actions.createInvoiceDraft(dispute));
    expect(await actions.saveInvoiceDraft(made.id, 1, input({ recipients: [{ kind: "to", name: "", email: "nope" }] }))).toMatchObject({ ok: false, message: expect.stringMatching(/valid email/) });
    expect(await actions.saveInvoiceDraft(made.id, 1, input({ terms: "net_7" }))).toMatchObject({ ok: false });
    expect((await read(made.id))!.version).toBe(1);
    ok(await actions.saveInvoiceDraft(made.id, 1, input({ lines: [] })));
    expect(await actions.finalizeInvoice(made.id, crypto.randomUUID(), 2)).toEqual({ ok: false, message: "Add at least one line before finalizing." });
    expect(await actions.createInvoiceDraft("nope")).toMatchObject({ ok: false });
    await actions.deleteInvoiceDraft(made.id);
  });

  it("a paralegal, and an attorney off the matter, can do nothing to an invoice", async () => {
    as("dana");
    const made = ok(await actions.createInvoiceDraft(lease));
    ok(await actions.saveInvoiceDraft(made.id, 1, input()));
    for (const who of ["priya", "sam"] as const) {
      as(who);
      expect(await actions.createInvoiceDraft(lease), who).toMatchObject({ ok: false });
      expect(await actions.saveInvoiceDraft(made.id, 2, input({ memo: "x" })), who).toMatchObject({ ok: false });
      expect(await actions.finalizeInvoice(made.id, crypto.randomUUID(), 2), who).toMatchObject({ ok: false });
      expect(await actions.deleteInvoiceDraft(made.id), who).toMatchObject({ ok: false });
      expect(await actions.duplicateInvoice(made.id), who).toMatchObject({ ok: false });
      expect(await actions.voidInvoice(made.id, "x"), who).toMatchObject({ ok: false });
    }
    as("dana");
    expect((await read(made.id))!).toMatchObject({ status: "draft", version: 2, memo: null });
    await actions.deleteInvoiceDraft(made.id);
  });

  it("finalizing takes the next number once, stores the PDF once, and the stored file never changes", async () => {
    as("dana");
    const before = (await list({ sort: "number_desc" })).rows.flatMap((r) => (r.number ? [r.number] : []));
    as("sam");
    const made = ok(await actions.createInvoiceDraft(dispute));
    ok(await actions.saveInvoiceDraft(made.id, 1, input()));
    const key = crypto.randomUUID();
    const [a, b] = await Promise.all([actions.finalizeInvoice(made.id, key, 2), actions.finalizeInvoice(made.id, key, 2)]);
    expect(ok(a).number).toBe(ok(b).number);
    // Numbers start again each year, so the one before is the last of the same year, if the year has one.
    const year = ok(a).number.slice(0, -4);
    const last = Math.max(0, ...before.filter((n) => n.startsWith(year)).map((n) => Number(n.slice(-4))));
    expect(Number(ok(a).number.slice(-4))).toBe(last + 1);
    expect(await actions.finalizeInvoice(made.id, crypto.randomUUID(), 2)).toMatchObject({ ok: false, message: expect.stringMatching(/already finalized/) });

    const inv = (await read(made.id))!;
    expect(inv).toMatchObject({ status: "open", approval: "approved", hasPdf: true, totalCents: 71250, amountDueCents: 71250 });
    expect(inv.events.filter((e) => e.type === "pdf_stored")).toHaveLength(1);
    const file = join(dir, "invoices", invoicePdfPath(firmId, made.id));
    expect(existsSync(file)).toBe(true);
    const stored = readFileSync(file);
    expect(stored.subarray(0, 5).toString()).toBe("%PDF-");
    const again = await asViewer((q, v) => storedInvoicePdf(q, v.firm.id, inv));
    expect(Buffer.compare(again, stored)).toBe(0);

    // A finalized invoice can't be saved or deleted.
    expect(await actions.saveInvoiceDraft(made.id, inv.version, input({ memo: "Later" }))).toMatchObject({ ok: false, message: expect.stringMatching(/finalized/) });
    expect(await actions.deleteInvoiceDraft(made.id)).toMatchObject({ ok: false });
    expect((await read(made.id))!.totalCents).toBe(71250);
  }, 60_000);

  it("finalizing a draft that changed since it was reviewed is refused and takes no number", async () => {
    as("sam");
    const made = ok(await actions.createInvoiceDraft(dispute));
    ok(await actions.saveInvoiceDraft(made.id, 1, input()));
    ok(await actions.saveInvoiceDraft(made.id, 2, input({ memo: "Changed in another tab" })));
    expect(await actions.finalizeInvoice(made.id, crypto.randomUUID(), 2)).toMatchObject({ ok: false, stale: true });
    expect((await read(made.id))!).toMatchObject({ status: "draft", number: null });
    await actions.deleteInvoiceDraft(made.id);
  });

  it("billing staff's role is checked by the database: Dana finalizes on Sam's matter, Sam can't on Dana's", async () => {
    as("dana");
    const onRidgeway = ok(await actions.createInvoiceDraft(ridgeway));
    ok(await actions.saveInvoiceDraft(onRidgeway.id, 1, input({ recipients: [] })));
    as("sam");
    expect((await read(onRidgeway.id))!).toMatchObject({ canFinalize: false, leadName: "Dana Okafor" });
    expect(await actions.finalizeInvoice(onRidgeway.id, crypto.randomUUID(), 2)).toMatchObject({ ok: false, message: expect.stringMatching(/approval/) });
    expect((await read(onRidgeway.id))!.status).toBe("draft");
    as("dana");
    await actions.deleteInvoiceDraft(onRidgeway.id);
  });

  it("voids with a reason, marks uncollectible, and duplicates into a new draft", async () => {
    as("sam");
    const made = ok(await actions.createInvoiceDraft(dispute));
    ok(await actions.saveInvoiceDraft(made.id, 1, input()));
    const number = ok(await actions.finalizeInvoice(made.id, crypto.randomUUID(), 2)).number;
    expect(await actions.voidInvoice(made.id, "  ")).toMatchObject({ ok: false });
    ok(await actions.markInvoiceUncollectible(made.id));
    expect((await read(made.id))!.status).toBe("uncollectible");
    expect(await actions.markInvoiceUncollectible(made.id)).toMatchObject({ ok: false });
    ok(await actions.voidInvoice(made.id, "Client dissolved"));
    const voided = (await read(made.id))!;
    expect(voided).toMatchObject({ status: "void", number, voidReason: "Client dissolved" });
    expect((await list({ tab: "outstanding" })).rows.some((r) => r.id === made.id)).toBe(false);

    const copy = ok(await actions.duplicateInvoice(made.id));
    const draft = (await read(copy.id))!;
    expect(draft).toMatchObject({ status: "draft", number: null, totalCents: 71250, duplicateOfNumber: number });
    expect(draft.lines).toHaveLength(1);
    await actions.deleteInvoiceDraft(copy.id);
  }, 60_000);

  it("pre-bill review: a write-down, a no-charge line and a split, then ask, send back, approve and finalize", async () => {
    const { awaitingApprovalOn } = await import("./invoices");
    const { adjustmentText, writtenOffCents } = await import("@/lib/billing");
    const line = input().lines[0]!;
    as("sam");
    const made = ok(await actions.createInvoiceDraft(ridgeway));
    const saved = ok(
      await actions.saveInvoiceDraft(
        made.id,
        1,
        input({ recipients: [], lines: [{ ...line, writeDownCents: 11250, adjustNote: "Agreed cap" }, { ...line, description: "Courtesy call", noCharge: true }, { ...line, description: "Deposition" }] }),
      ),
    );
    expect(saved).toMatchObject({ lineAmounts: [60000, 0, 71250], subtotalCents: 131250 });
    expect(await actions.saveInvoiceDraft(made.id, saved.version, input({ lines: [{ ...line, writeDownCents: 80000 }] }))).toMatchObject({ ok: false, message: expect.stringMatching(/write-down/) });

    // A written-down line doesn't split; the third does, into 30 and 60 minutes.
    expect(await actions.splitInvoiceLine(made.id, saved.version, 0, 30)).toMatchObject({ ok: false, message: expect.stringMatching(/write-down/) });
    ok(await actions.splitInvoiceLine(made.id, saved.version, 2, 30));
    let inv = (await read(made.id))!;
    expect(inv.lines.map((l) => [l.minutes, l.amountCents, l.listCents ?? null, l.noCharge])).toEqual([
      [90, 60000, 71250, false],
      [90, 0, 71250, true],
      [30, 23750, null, false],
      [60, 47500, null, false],
    ]);
    expect(writtenOffCents(inv.lines)).toBe(82500);
    expect(inv.lines.map((l) => adjustmentText(l, (c) => `$${c / 100}`))).toEqual(["Courtesy discount of $112.5 from $712.5", "No charge (value $712.5)", null, null]);
    expect(inv.events.map((e) => e.type)).toContain("line_split");
    expect(await actions.repriceInvoice(made.id, inv.version)).toMatchObject({ ok: true });
    inv = (await read(made.id))!;

    // Sam asks; the draft waits on Dana's list and nobody else's.
    expect(inv).toMatchObject({ canFinalize: false, canApprove: false });
    ok(await actions.requestInvoiceApproval(made.id, inv.version, "  Ready for you  "));
    expect(await actions.approveInvoice(made.id, inv.version)).toMatchObject({ ok: false, message: expect.stringMatching(/lead attorney/) });
    expect(await asViewer((q, v) => awaitingApprovalOn(q, v.firm.id))).toEqual([]);
    as("dana");
    expect(await asViewer((q, v) => awaitingApprovalOn(q, v.firm.id))).toMatchObject([{ id: made.id, requestedByName: "Sam Reyes" }]);
    expect((await read(made.id))!.review).toMatchObject({ requestedByName: "Sam Reyes", requestNote: "Ready for you" });
    expect(await actions.returnInvoice(made.id, inv.version, " ")).toMatchObject({ ok: false });
    ok(await actions.returnInvoice(made.id, inv.version, "Bill the call"));
    expect(await asViewer((q, v) => awaitingApprovalOn(q, v.firm.id))).toEqual([]);

    as("sam");
    expect((await read(made.id))!.review).toMatchObject({ requestedAt: null, returnedByName: "Dana Okafor", returnNote: "Bill the call" });
    ok(await actions.requestInvoiceApproval(made.id, inv.version, ""));
    as("dana");
    ok(await actions.approveInvoice(made.id, inv.version));
    as("sam");
    inv = (await read(made.id))!;
    expect(inv).toMatchObject({ approval: "approved", canFinalize: true, review: { approvedByName: "Dana Okafor", returnNote: null } });
    ok(await actions.finalizeInvoice(made.id, crypto.randomUUID(), inv.version));
    inv = (await read(made.id))!;
    expect(inv).toMatchObject({ status: "open", totalCents: inv.subtotalCents, hasPdf: true, review: { approvedByName: "Dana Okafor" } });
    expect(inv.lines[1]).toMatchObject({ noCharge: true, amountCents: 0 });
    expect(inv.events.map((e) => e.type)).toEqual(expect.arrayContaining(["approval_requested", "approval_returned", "approved", "finalized"]));
  }, 60_000);
});
