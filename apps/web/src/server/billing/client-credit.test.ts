// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULT_INVOICE_QUERY } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A client's credit on the server (M5, slice 4c), as a person keeps, uses and refunds it, against a local Postgres with
 * the real migrations and the seeded firm. The database's own rules are in packages/db/test/client-credit.test.ts.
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

const { issueCreditNote, refundClientCredit } = await import("@/app/(paper)/(app)/invoices/correction-actions");
const { draftCredit, finalizeInvoice, sendInvoice, voidInvoice } = await import("@/app/(paper)/(app)/invoices/actions");
const { invoicePayLink } = await import("@/app/(paper)/(app)/invoices/payments/actions");
const { clientCreditAvailableOn, readClientCreditsOn } = await import("./client-credit");
const { readCreditNotesOn } = await import("./credit-notes");
const { readLocalEmails } = await import("./email");
const { readInvoiceOn } = await import("./invoice");
const { readInvoicesOn } = await import("./invoices");
const { payLinkToken } = await import("./pay-link");
const { readInvoicePaymentsOn, readPayPage } = await import("./payments");
const { SimulatedProvider } = await import("./provider");
const { asViewer } = await import("@/server/sql");

const { dana, priya } = SEED.people;
const firmId = SEED.firmId;
let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const ok = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r as Extract<T, { ok: true }>;
};
const read = async (id: string) => (await asViewer((q, v) => readInvoiceOn(q, v.firm.id, id)))!;
const paymentsOn = (id: string) => asViewer((q) => readInvoicePaymentsOn(q, id));
const creditList = () => asViewer((q, v) => readClientCreditsOn(q, v.firm.id));
const credits = async () => (await creditList()).credits;
const key = () => crypto.randomUUID();
const mails = (kind: string, number: string) => readLocalEmails().filter((m) => m.kind === kind && m.text.includes(number));

/** A draft on the contract dispute, billed to Marcus Hale. */
const draft = (cents: number) =>
  db.asMember(dana, async (q) => {
    const d = (await q.query<{ id: string; version: number }>("select id::text as id, version from public.invoice_create_draft($1)", [SEED.matters.contractDispute])).rows[0]!;
    await q.query("select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
      d.id,
      d.version,
      JSON.stringify({ terms: "net_30", recipients: [{ name: "Marcus Hale", email: "marcus.hale@example.com" }] }),
      JSON.stringify([{ kind: "flat_fee", description: "Settlement work", quantity: 1, rate_cents: cents }]),
    ]);
    return d.id;
  });

/** Finalized, with its payment link made. */
async function invoice(cents = 100000): Promise<string> {
  const id = await draft(cents);
  await db.asMember(dana, (q) => q.query("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [id, key()]));
  ok(await invoicePayLink(id));
  return id;
}

const payByCard = (id: string, card: string) => new SimulatedProvider().confirmCard({ token: payLinkToken(id), key: key() }, card);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-refunds-"));
  vi.stubEnv("SPECTOR_DATA_DIR", dir);
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, firmId))!, priya: (await memberOf(db, priya, firmId))! };
}, 180_000);

afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

/** $1,000.00 paid by card, with `cents` of it credited and kept. */
async function kept(cents: number) {
  const id = await invoice();
  await payByCard(id, "4242424242424242");
  const [payment] = await paymentsOn(id);
  const note = ok(
    await issueCreditNote(id, key(), {
      reason: "courtesy",
      note: "",
      lines: [{ invoiceLineId: null, description: "Goodwill credit", amountCents: cents }],
      keeps: [{ paymentId: payment!.id, amountCents: cents }],
    }),
  );
  return { id, payment: payment!, note };
}

describe("a client's credit", () => {
  it("is kept by a credit note, pays the next invoice by itself, and is theirs again when that one is voided", async () => {
    as("dana");
    const paidTab = async () => (await asViewer((q, v) => readInvoicesOn(q, v.firm.id, v.firm.timezone, DEFAULT_INVOICE_QUERY))).tabs.find((t) => t.tab === "paid")!.cents!;
    const before = await paidTab();
    const { id, payment, note } = await kept(30000);
    expect(note.refund).toBeNull();
    expect(await read(id)).toMatchObject({ status: "paid", amountPaidCents: 70000, creditedCents: 30000, amountDueCents: 0, keepsCredit: true });
    expect((await paymentsOn(id))[0]).toMatchObject({ refundedCents: 0, keptCents: 30000 });
    const [issued] = await asViewer((q) => readCreditNotesOn(q, id));
    expect(issued).toMatchObject({ keptCents: 30000, refundedCents: 0, creditBackCents: 0, hasPdf: true });
    expect(await credits()).toEqual([
      expect.objectContaining({ leftCents: 30000, amountCents: 30000, invoiceId: id, clientName: (await read(id)).clientName, method: "card", cardLast4: "4242", canRefund: true }),
    ]);
    expect(await creditList()).toMatchObject({ count: 1, totalCents: 30000 });
    expect(await readPayPage(payLinkToken(id), false)).toMatchObject({ keptCents: 30000, clientCreditCents: 0, amountPaidCents: 70000 });

    const next = await draft(20000);
    expect(await asViewer((q) => clientCreditAvailableOn(q, next))).toBe(30000);
    const covered = await invoice(20000);
    expect(await read(covered)).toMatchObject({ status: "paid", displayStatus: "paid", clientCreditCents: 20000, amountPaidCents: 0, amountDueCents: 0 });
    // The Paid tab counts the money once, on whichever invoice it now pays.
    expect(await paidTab()).toBe(before + 70000 + 20000);
    ok(await sendInvoice(covered, ""));
    const [mail] = mails("invoice", (await read(covered)).number!);
    expect(mail!.subject).toContain("paid by your credit");
    expect(mail!.text).toContain("Your credit with the firm paid it, so nothing is due.");
    expect(mail!.text).not.toContain("/pay/");

    const part = await invoice(50000);
    expect(await read(part)).toMatchObject({ status: "open", clientCreditCents: 10000, amountDueCents: 40000 });
    expect(await readPayPage(payLinkToken(part), false)).toMatchObject({ clientCreditCents: 10000, amountDueCents: 40000 });
    expect(await credits()).toEqual([]);
    ok(await voidInvoice(part, "Wrong matter"));
    expect(await credits()).toEqual([expect.objectContaining({ leftCents: 10000, amountCents: 30000 })]);

    // Refunded instead: to the card it came from, and no invoice is owed again.
    const [credit] = await credits();
    expect(await refundClientCredit(credit!.id, key(), { amountCents: 10001, reason: "Asked for it", reference: "" })).toEqual({ ok: false, message: "That's more than is left of this credit. Reload to see it as it stands." });
    const press = key();
    const input = { amountCents: 10000, reason: "Asked for it", reference: "" };
    expect(ok(await refundClientCredit(credit!.id, press, input)).refund).toEqual({ cents: 10000, onItsWay: false, arrivesOn: null });
    ok(await refundClientCredit(credit!.id, press, input));
    expect(await credits()).toEqual([]);
    expect((await paymentsOn(id))[0]).toMatchObject({ id: payment.id, refundedCents: 10000, keptCents: 20000 });
    expect(await read(id)).toMatchObject({ status: "paid", amountPaidCents: 70000, amountDueCents: 0 });
    const [told] = mails("refund", (await read(id)).number!);
    expect(told!.text).toContain("Refunded to: Card ending 4242");
    expect(told!.text).toContain("Amount now due: $0.00");
  });

  it("is read again for each review, and an invoice isn't issued for more than its review said", async () => {
    as("dana");
    await kept(30000);
    const [first, second] = [await draft(30000), await draft(50000)];
    expect(ok(await draftCredit(second)).cents).toBe(30000);
    const version = async (id: string) => (await read(id)).version;
    ok(await finalizeInvoice(first, key(), await version(first), 30000));
    expect(await finalizeInvoice(second, key(), await version(second), 30000)).toMatchObject({ ok: false, creditChanged: true, message: expect.stringMatching(/credit changed/) });
    expect(ok(await draftCredit(second)).cents).toBe(0);
    ok(await finalizeInvoice(second, key(), await version(second), 0));
    expect(await read(second)).toMatchObject({ status: "open", amountDueCents: 50000 });
    // Credit paid all of the first and no money was received on it, so it can still be voided.
    ok(await voidInvoice(first, "Wrong client"));
    expect(await creditList()).toMatchObject({ count: 1, totalCents: 30000 });
    const [credit] = await credits();
    ok(await refundClientCredit(credit!.id, key(), { amountCents: 30000, reason: "Asked for it", reference: "" }));
  });

  it("is refused in words: to someone who sees no billing, and from trust", async () => {
    as("dana");
    const { id } = await kept(5000);
    const [credit] = await credits();
    as("priya");
    expect(await refundClientCredit(credit!.id, key(), { amountCents: 5000, reason: "Asked for it", reference: "" })).toMatchObject({ ok: false });
    expect(await credits()).toEqual([]);
    as("dana");
    ok(await refundClientCredit(credit!.id, key(), { amountCents: 5000, reason: "Asked for it", reference: "" }));

    const trust = await invoice();
    await db.asMember(dana, (q) => q.query("select public.payment_record($1, $2, $3::jsonb)", [trust, key(), JSON.stringify({ method: "trust_transfer", amount_cents: 100000, destination: "operating" })]));
    const [payment] = await paymentsOn(trust);
    expect(
      await issueCreditNote(trust, key(), { reason: "courtesy", note: "", lines: [{ invoiceLineId: null, description: "Goodwill", amountCents: 1000 }], keeps: [{ paymentId: payment!.id, amountCents: 1000 }] }),
    ).toEqual({ ok: false, message: "Money that came from trust can't be kept as credit. It goes back to trust." });
    expect(id).not.toBe(trust);
  });
});
