import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DraftInput } from "@/lib/billing";
import { taxNotice } from "@/lib/billing-tax";

/**
 * Sales tax on the server (M5, Slice 5d), against a local Postgres with the real migrations and the seeded firm. Dana
 * owns the firm, Sam is an attorney, Priya is a paralegal. The rules themselves are in packages/db/test/sales-tax.test.ts.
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
vi.mock("next/server", async (importActual) => ({ ...(await importActual<typeof import("next/server")>()), after: () => {} }));

const { removeTaxRate, saveTaxRate } = await import("@/app/(paper)/(app)/settings/invoicing/list-actions");
const { createInvoiceDraft, finalizeInvoice, saveInvoiceDraft } = await import("@/app/(paper)/(app)/invoices/actions");
const { issueCreditNote } = await import("@/app/(paper)/(app)/invoices/correction-actions");
const { exportBilling, exportLedes } = await import("@/app/(paper)/(app)/invoices/export-actions");
const { readTaxRatesOn } = await import("./tax");
const { readInvoiceOn } = await import("./invoice");
const { readCreditNotesOn } = await import("./credit-notes");
const { readOverviewOn } = await import("./overview");
const { readPayPage, registerPayLinkOn } = await import("./payments");
const { asViewer } = await import("@/server/sql");

const { dana, sam, priya } = SEED.people;
const { contractDispute } = SEED.matters;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const rates = () => asViewer((q, v) => readTaxRatesOn(q, v.firm.id));
const read = async (id: string) => (await asViewer((q, v) => readInvoiceOn(q, v.firm.id, id)))!;
const LINES: DraftInput["lines"] = [
  { kind: "time", entryDate: null, timekeeperId: sam, description: "Drafting", minutes: 60, quantity: null, rateCents: 100_000 },
  { kind: "expense", entryDate: null, timekeeperId: null, description: "Filing fee", minutes: null, quantity: 1, rateCents: 40_000, taxed: false },
];
const input = (tax?: DraftInput["tax"], lines = LINES): DraftInput => ({ terms: "net_30", memo: "", footer: "", discount: null, recipients: [], lines, ...(tax === undefined ? {} : { tax }) });
const save = async (id: string, what: DraftInput) => saveInvoiceDraft(id, (await read(id)).version, what);
async function draft(what: DraftInput): Promise<string> {
  const made = await createInvoiceDraft(contractDispute);
  if (!made.ok) throw new Error(made.message);
  expect(await save(made.id, what)).toMatchObject({ ok: true });
  return made.id;
}
async function issue(id: string) {
  expect(await finalizeInvoice(id, crypto.randomUUID(), (await read(id)).version)).toMatchObject({ ok: true });
  return read(id);
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-billing-tax-"));
  vi.stubEnv("SPECTOR_DATA_DIR", dir);
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, sam: (await memberOf(db, sam, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
}, 240_000);
afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("the firm's rates", () => {
  it("are changed by owners and admins, read by whoever sees billing, and off until there is one", async () => {
    as("dana");
    expect(await rates()).toEqual([]);
    const plain = await read(await draft(input()));
    expect(plain).toMatchObject({ tax: null, taxCents: 0, totalCents: 140_000 });
    as("sam");
    expect(await saveTaxRate({ id: null, name: "GRT", place: "", ppm: 76_250, isDefault: false })).toEqual({ ok: false, message: "Only owners and admins change invoicing settings." });
    as("dana");
    expect(await saveTaxRate({ id: null, name: " New Mexico tax ", place: "Santa Fe", ppm: 76_250, isDefault: false })).toEqual({ ok: true });
    expect(await saveTaxRate({ id: null, name: "new mexico TAX", place: "", ppm: 80_000, isDefault: false })).toEqual({ ok: false, field: "name", message: "The firm has a tax rate with this name." });
    expect(await saveTaxRate({ id: null, name: "Too much", place: "", ppm: 300_001, isDefault: false })).toMatchObject({ ok: false });
    as("sam");
    expect(await rates()).toEqual([{ id: expect.any(String), name: "New Mexico tax", place: "Santa Fe", ppm: 76_250, isDefault: false }]);
    as("priya");
    expect(await rates()).toEqual([]);
  });

  it("aren't there in the minutes before the database has them", async () => {
    const early = { query: async () => ({ rows: [{ on: false }] }) } as never;
    expect(await readTaxRatesOn(early, SEED.firmId)).toEqual([]);
  });
});

describe("an invoice with one", () => {
  it("is taxed on the lines that aren't marked, keeps what it has when a save doesn't say, and drops it for none", async () => {
    as("dana");
    const [rate] = await rates();
    const id = await draft(input({ rateId: rate!.id, ppm: rate!.ppm }));
    const taxed = { tax: { rateId: rate!.id, name: "New Mexico tax", ppm: 76_250 }, taxableCents: 100_000, taxCents: 7_625, totalCents: 147_625 };
    expect(await read(id)).toMatchObject(taxed);
    expect((await read(id)).lines.map((l) => l.taxed)).toEqual([true, false]);
    expect(await save(id, input())).toMatchObject({ ok: true });
    expect(await read(id)).toMatchObject(taxed);
    expect(await save(id, input(null))).toMatchObject({ ok: true, totalCents: 140_000 });
    expect((await read(id)).tax).toBeNull();
  });

  it("keeps its percentage when the firm's changes, and is told; another page's old one is refused", async () => {
    as("dana");
    const [rate] = await rates();
    const [id, other] = [await draft(input({ rateId: rate!.id, ppm: rate!.ppm })), await draft(input())];
    expect(await saveTaxRate({ id: rate!.id, name: rate!.name, place: "", ppm: 80_000, isDefault: false })).toEqual({ ok: true });
    const has = (await read(id)).tax!;
    expect(taxNotice(has, await rates())).toMatchObject({ message: "New Mexico tax is 8% now. This draft has 7.625%.", now: { ppm: 80_000 } });
    expect(await save(id, input({ rateId: has.rateId, ppm: has.ppm }))).toMatchObject({ ok: true, totalCents: 147_625 });
    expect(await save(other, input({ rateId: has.rateId, ppm: has.ppm }))).toEqual({
      ok: false,
      message: "That tax rate changed since you opened this draft. Choose another under Tax, or reload to see the new one.",
    });
    expect(await save(id, input({ rateId: has.rateId, ppm: 80_000 }))).toMatchObject({ ok: true, totalCents: 148_000 });
    expect(taxNotice((await read(id)).tax, await rates())).toBeNull();
    // Only its name is new: the invoice goes out by that one.
    expect(await saveTaxRate({ id: rate!.id, name: "NM gross receipts tax", place: "", ppm: 80_000, isDefault: false })).toEqual({ ok: true });
    expect((await issue(id)).tax).toMatchObject({ name: "NM gross receipts tax", ppm: 80_000 });
  });

  it("says so to the client, and in the files a firm files its tax from", async () => {
    as("dana");
    const [rate] = await rates();
    // What the firm's hours were billed for, on the Overview.
    const hours = async () => (await asViewer((q, v) => readOverviewOn(q, v.firm.id, "months12"))).byLead.reduce((sum, r) => sum + r.timeBilledCents, 0);
    const before = await hours();
    const inv = await issue(await draft(input({ rateId: rate!.id, ppm: rate!.ppm })));
    const path = await asViewer((q) => registerPayLinkOn(q, inv.id));
    const view = await readPayPage(path.replace("/pay/", ""), false);
    expect(view).toMatchObject({ taxName: "NM gross receipts tax", taxPpm: 80_000, taxCents: 8_000, totalCents: 148_000 });
    expect(view && view.status !== "void" && view.lines.map((l) => l.taxed)).toEqual([true, false]);

    expect((await hours()) - before).toBe(100_000);
    const note = await issueCreditNote(inv.id, crypto.randomUUID(), { reason: "courtesy", note: "", lines: [{ invoiceLineId: null, description: "Goodwill", amountCents: 14_800 }], refunds: [], keeps: [], creditBackCents: 0 });
    expect(note).toMatchObject({ ok: true });
    expect(await asViewer((q) => readCreditNotesOn(q, inv.id))).toMatchObject([{ totalCents: 14_800, taxCents: 800 }]);
    // A tenth of it, tax or no tax.
    expect((await hours()) - before).toBe(90_000);

    const file = await exportBilling({ list: "invoices", format: "csv", params: `tab=all&q=${inv.number}` });
    if (!file.ok) throw new Error(file.message);
    const [header, line] = String(file.content).replace("\uFEFF", "").trimEnd().split("\r\n");
    const cells = Object.fromEntries(header!.split(",").map((h, i) => [h, line!.split(",")[i]]));
    expect(cells).toMatchObject({ "Taxable amount": "1000.00", Tax: "80.00", "Tax name": "NM gross receipts tax", Total: "1480.00", Credited: "148.00", "Tax credited": "8.00" });

    const ledes = await exportLedes({ invoiceId: inv.id, taxId: "12-3456789", clientCode: "BELL", matterCode: "", was: { taxId: null, clientCode: null, matterCode: null } });
    if (!ledes.ok) throw new Error(ledes.message);
    const tax = ledes.content.split("\r\n").find((r) => r.includes("NM gross receipts tax"));
    expect(tax).toContain("|E|");
    expect(tax).toContain("80.00");
  });

  it("removed, a rate stays where it is and can't be chosen", async () => {
    as("dana");
    const [rate] = await rates();
    const [has, late] = [await draft(input({ rateId: rate!.id, ppm: rate!.ppm })), await draft(input())];
    expect(await removeTaxRate(rate!.id)).toEqual({ ok: true });
    expect(await rates()).toEqual([]);
    expect(taxNotice((await read(has)).tax, [])).toEqual({ message: "NM gross receipts tax was removed from the firm's rates. This draft still has it.", now: null });
    expect(await save(has, input({ rateId: rate!.id, ppm: rate!.ppm }))).toMatchObject({ ok: true });
    expect(await save(late, input({ rateId: rate!.id, ppm: rate!.ppm }))).toMatchObject({ ok: false });
    expect((await issue(has)).taxCents).toBe(8_000);
  });
});
