import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { inflateSync } from "node:zlib";
import { formatMoney, type LineKind } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DraftInput } from "@/lib/billing";

/**
 * Acceptance (M5, Slice 7): every amount agrees to the cent in the database, on the invoice, in the PDF, in the email and
 * on the client's page, for every case in money-cases.json. The editor adds up with the same `invoiceTotals` the cases
 * are first checked against (packages/core/src/billing/money.test.ts).
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", async (importActual) => ({ ...(await importActual<typeof import("next/server")>()), after: () => {} }));

const { createInvoiceDraft, finalizeInvoice, saveInvoiceDraft, sendInvoice } = await import("@/app/(paper)/(app)/invoices/actions");
const { saveTaxRate } = await import("@/app/(paper)/(app)/settings/invoicing/list-actions");
const { readLocalEmails } = await import("./email");
const { readInvoiceOn } = await import("./invoice");
const { payLinkToken } = await import("./pay-link");
const { readPayPage, registerPayLinkOn } = await import("./payments");
const { storedInvoicePdf } = await import("./pdf");
const { readTaxRatesOn } = await import("./tax");
const { asViewer } = await import("@/server/sql");

interface Case {
  name: string;
  lines: { kind: LineKind; minutes?: number; quantity?: number; rateCents: number }[];
  discount: DraftInput["discount"];
  increment: number;
  taxPpm?: number;
  untaxed?: number[];
  expected: { lineAmounts: number[]; subtotalCents: number; discountCents: number; taxCents: number; totalCents: number };
}
const CASES = JSON.parse(readFileSync(resolve(process.cwd(), "../../packages/core/src/billing/money-cases.json"), "utf8")) as Case[];
const { dana } = SEED.people;
const read = async (id: string) => (await asViewer((q, v) => readInvoiceOn(q, v.firm.id, id)))!;
const setIncrement = (minutes: number) => db.asServer((q) => q.query("update public.billing_settings set time_increment_minutes = $2 where workspace_id = $1", [SEED.firmId, minutes]));

/** The words of a PDF in the built-in fonts, one piece of text to a line. */
function wordsOf(pdf: Buffer): string[] {
  const file = pdf.toString("latin1");
  const words: string[] = [];
  for (const m of file.matchAll(/\/Length (\d+)[^>]*>>\s*stream\r?\n/g)) {
    const from = m.index + m[0].length;
    let page: string;
    try {
      page = inflateSync(pdf.subarray(from, from + Number(m[1]))).toString("latin1");
    } catch {
      continue;
    }
    for (const t of page.matchAll(/\[((?:<[0-9a-f]*>|[\s\d.-]+)*)\]\s*TJ/gi))
      words.push([...t[1]!.matchAll(/<([0-9a-f]*)>/gi)].map((h) => Buffer.from(h[1]!, "hex").toString("latin1")).join(""));
  }
  return words;
}

let dir: string;
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-amounts-"));
  vi.stubEnv("SPECTOR_DATA_DIR", dir);
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  member = await memberOf(db, dana, SEED.firmId);
}, 240_000);
afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("every amount agrees to the cent", () => {
  // A bill for less than nothing is never issued, and neither is an empty one.
  const issued = CASES.filter((c) => c.expected.totalCents >= 0 && c.lines.length > 0);

  it(`on the invoice, its PDF, its email and the client's page, in ${issued.length} of the ${CASES.length} shared cases`, async () => {
    expect(CASES.length - issued.length).toBe(2);
    for (const ppm of new Set(CASES.flatMap((c) => c.taxPpm ?? []))) expect(await saveTaxRate({ id: null, name: `Rate ${ppm}`, place: "", ppm, isDefault: false })).toEqual({ ok: true });
    const rates = new Map((await asViewer((q, v) => readTaxRatesOn(q, v.firm.id))).map((r) => [r.ppm, r.id]));

    for (const c of issued) {
      await setIncrement(c.increment);
      const made = await createInvoiceDraft(SEED.matters.contractDispute);
      if (!made.ok) throw new Error(made.message);
      const { id } = made;
      const lines = c.lines.map((l, i) => ({
        kind: l.kind, entryDate: null, timekeeperId: l.kind === "time" ? dana : null, description: `Line ${i + 1}`, minutes: l.minutes ?? null, quantity: l.quantity ?? null, rateCents: l.rateCents,
        ...(c.untaxed?.includes(i) ? { taxed: false } : {}),
      }));
      const tax = c.taxPpm ? { rateId: rates.get(c.taxPpm)!, ppm: c.taxPpm } : null;
      const saved = await saveInvoiceDraft(id, (await read(id)).version, { terms: "net_30", memo: "", footer: "", discount: c.discount, recipients: [{ kind: "to", name: "Marcus Hale", email: "marcus.hale@example.com" }], lines, tax });
      expect(saved, c.name).toMatchObject({ ok: true });
      expect(await finalizeInvoice(id, crypto.randomUUID(), (await read(id)).version), c.name).toMatchObject({ ok: true });

      const { lineAmounts, subtotalCents, discountCents, taxCents, totalCents } = c.expected;
      const invoice = await read(id);
      const sums = { subtotalCents, discountCents, taxCents, totalCents };
      expect(invoice, c.name).toMatchObject({ ...sums, amountDueCents: totalCents, status: totalCents > 0 ? "open" : "paid" });
      expect(invoice.lines.map((l) => l.amountCents), c.name).toEqual(lineAmounts);

      const words = wordsOf(await asViewer((q, v) => storedInvoicePdf(q, v.firm.id, invoice)));
      const inPdf = (cents: number) => formatMoney(cents).replace("−", "-");
      expect(words, c.name).toEqual(expect.arrayContaining([invoice.number, "Subtotal", inPdf(subtotalCents), "Total due", inPdf(totalCents), ...lineAmounts.map(inPdf)]));
      expect(words.some((w) => w.startsWith("Discount")), c.name).toBe(discountCents > 0);
      if (discountCents > 0) expect(words, c.name).toContain(inPdf(-discountCents));
      if (taxCents > 0) expect(words, c.name).toContain(inPdf(taxCents));

      await asViewer((q) => registerPayLinkOn(q, id));
      const page = await readPayPage(payLinkToken(id), false);
      expect(page, c.name).toMatchObject({ ...sums, amountDueCents: totalCents, status: invoice.status });
      expect(page && "lines" in page ? page.lines.map((l) => l.amountCents) : null, c.name).toEqual(lineAmounts);

      if (totalCents === 0) continue;
      expect(await sendInvoice(id, ""), c.name).toEqual({ ok: true, sent: true });
      const mail = readLocalEmails().filter((m) => m.subject.includes(invoice.number!));
      expect(mail, c.name).toHaveLength(1);
      expect(mail[0]!.text, c.name).toContain(formatMoney(totalCents));
      expect(mail[0]!.html, c.name).toContain(formatMoney(totalCents));
      expect(mail[0]!.attachments, c.name).toEqual([{ filename: expect.stringContaining(invoice.number!), bytes: expect.any(Number) }]);
    }
  }, 240_000);
});
