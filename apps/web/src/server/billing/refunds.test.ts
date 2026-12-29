// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULT_INVOICE_QUERY } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Refunds on the server (M5, slice 4b), as a person makes them: through the simulated processor and its signed events,
 * the billing clock and the email, against a local Postgres with the real migrations and the seeded firm. Dana owns the
 * firm; Priya is a paralegal and sees no billing. The database's own rules are in packages/db/test/refunds.test.ts.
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

const { issueCreditNote, recordRefundSent, refundPayment, voidCreditNote } = await import("@/app/(paper)/(app)/invoices/correction-actions");
const { advanceBillingClock, invoicePayLink, recordPayment } = await import("@/app/(paper)/(app)/invoices/payments/actions");
const { readCreditNotesOn } = await import("./credit-notes");
const { readLocalEmails } = await import("./email");
const { readInvoiceOn } = await import("./invoice");
const { readInvoicesOn } = await import("./invoices");
const { billingWebhookSecret, payLinkToken, signEvent } = await import("./pay-link");
const { readInvoicePaymentsOn, readInvoiceRefundsOn, readPaymentsOn, readPayPage, settleDueTransfers, workRefunds } = await import("./payments");
const { receiveProviderEvent, SimulatedProvider } = await import("./provider");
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
const refundsOn = async (id: string) => (await asViewer((q) => readInvoiceRefundsOn(q, id)))!;
const summary = async () => (await asViewer((q, v) => readPaymentsOn(q, v.firm.id))).summary;
const key = () => crypto.randomUUID();
const mails = (number: string) => readLocalEmails().filter((m) => m.kind === "refund" && m.text.includes(number));

/** A finalized invoice for $1,000.00 on the contract dispute, billed to Marcus Hale, with its payment link made. */
async function invoice(): Promise<string> {
  const id = await db.asMember(dana, async (q) => {
    const d = (await q.query<{ id: string; version: number }>("select id::text as id, version from public.invoice_create_draft($1)", [SEED.matters.contractDispute])).rows[0]!;
    await q.query("select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
      d.id,
      d.version,
      JSON.stringify({ terms: "net_30", recipients: [{ name: "Marcus Hale", email: "marcus.hale@example.com" }] }),
      JSON.stringify([{ kind: "flat_fee", description: "Settlement work", quantity: 1, rate_cents: 100000 }]),
    ]);
    await q.query("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [d.id, key()]);
    return d.id;
  });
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

describe("refunding a card", () => {
  it("they still owe it: it goes back at once, the invoice opens again, and the client is told; a second press refunds nothing", async () => {
    as("dana");
    const id = await invoice();
    await payByCard(id, "4242424242424242");
    const [payment] = await paymentsOn(id);
    const before = await summary();
    const bar = async () => (await asViewer((q, v) => readInvoicesOn(q, v.firm.id, v.firm.timezone, DEFAULT_INVOICE_QUERY))).bar.received30;
    const received = await bar();
    const press = key();
    const input = { paymentId: payment!.id, amountCents: 40000, reference: "", reason: "Paid from the wrong card" };
    expect(ok(await refundPayment(id, press, input)).refund).toEqual({ cents: 40000, onItsWay: false, arrivesOn: null });
    expect(ok(await refundPayment(id, press, input)).refund.cents).toBe(40000);

    const after = await read(id);
    expect(after).toMatchObject({ status: "open", totalCents: 100000, amountPaidCents: 60000, creditedCents: 0, amountDueCents: 40000 });
    expect(await refundsOn(id)).toEqual([expect.objectContaining({ paymentId: payment!.id, amountCents: 40000, status: "succeeded", method: "card", fromAccount: "operating", reason: "Paid from the wrong card", createdByName: "Dana Okafor" })]);
    expect((await paymentsOn(id))[0]).toMatchObject({ status: "succeeded", amountCents: 100000, refundedCents: 40000 });

    const [mail, ...more] = mails(after.number!);
    expect(more).toEqual([]);
    expect(mail!.subject).toBe(`Refund from ${after.firm.name}: $400.00 on invoice ${after.number}`);
    expect(mail!.text).toContain("Refunded to: Card ending 4242");
    expect(mail!.text).toContain("Amount now due: $400.00");
    expect(mail!.text).toContain("/pay/");
    expect(mail!.text).not.toContain("wrong card");
    expect(mail!.attachments).toEqual([]);

    // The client's page: what they paid, what went back, and what is due again. Never the firm's reason.
    const page = await readPayPage(payLinkToken(id), false);
    expect(page).toMatchObject({ status: "open", amountPaidCents: 60000, amountDueCents: 40000, refunds: [{ method: "card", status: "succeeded", amountCents: 40000, cardLast4: "4242", toTrust: false }] });
    expect(JSON.stringify(page)).not.toContain("wrong card");

    // The month says both what came in and what went back; the money bar, what is left of it.
    expect((await summary()).refundedThisMonthCents).toBe(before.refundedThisMonthCents + 40000);
    expect((await summary()).receivedThisMonthCents).toBe(before.receivedThisMonthCents);
    expect((await bar()).cents).toBe(received.cents - 40000);
  });

  it("they no longer owe it: a credit note goes with it and the invoice stays settled; that credit note can't be voided", async () => {
    as("dana");
    const id = await invoice();
    await payByCard(id, "4242424242424242");
    const [payment] = await paymentsOn(id);
    const press = key();
    const issued = ok(
      await issueCreditNote(id, press, {
        reason: "billing_error",
        note: "Billed twice.",
        lines: [{ invoiceLineId: null, description: "Refund of the payment", amountCents: 25000 }],
        refunds: [{ paymentId: payment!.id, amountCents: 25000, reference: "" }],
      }),
    );
    expect(issued.refund).toEqual({ cents: 25000, onItsWay: false, arrivesOn: null });
    expect(await read(id)).toMatchObject({ status: "paid", amountPaidCents: 75000, creditedCents: 25000, amountDueCents: 0 });
    const [note] = await asViewer((q) => readCreditNotesOn(q, id));
    expect(note).toMatchObject({ totalCents: 25000, refundedCents: 25000, hasPdf: true });
    expect((await refundsOn(id))[0]).toMatchObject({ creditNoteId: note!.id });
    const [mail] = mails((await read(id)).number!);
    expect(mail!.text).toContain(`Credit note: ${note!.number}`);
    expect(mail!.text).not.toContain("/pay/");
    // Pressed again as one they still owe, after an answer that never arrived: refused, not taken for done.
    expect(await refundPayment(id, press, { paymentId: payment!.id, amountCents: 25000, reference: "", reason: "Again" })).toEqual({ ok: false, message: "This was already refunded. Reload to see how the invoice stands." });
    expect(await voidCreditNote(note!.id, "Changed our mind")).toEqual({ ok: false, message: "This credit note gave money back to the client, so it can't be voided." });
  });

  it("refuses more than is left, no reason, and a paralegal, in words", async () => {
    as("dana");
    const id = await invoice();
    await payByCard(id, "4242424242424242");
    const [payment] = await paymentsOn(id);
    const refund = (amountCents: number, reason = "Asked for it") => refundPayment(id, key(), { paymentId: payment!.id, amountCents, reference: "", reason });
    expect(await refund(100001)).toEqual({ ok: false, message: "That's more than is left to refund on this payment. Reload to see it as it stands." });
    expect(await refund(100, " ")).toEqual({ ok: false, message: "Check the amount, and say why in up to 500 characters." });
    as("priya");
    expect(await refund(100)).toMatchObject({ ok: false });
    as("dana");
    expect(await refundsOn(id)).toEqual([]);
  });
});

describe("a refund that takes days", () => {
  it("a bank transfer's is on its way, then arrives on the firm's clock", async () => {
    as("dana");
    const id = await invoice();
    await new SimulatedProvider().createIntent({ token: payLinkToken(id), key: key() }, "bank_transfer");
    ok(await advanceBillingClock({ days: 7 }));
    const [payment] = await paymentsOn(id);
    expect(payment!.status).toBe("succeeded");
    const { refund } = ok(await refundPayment(id, key(), { paymentId: payment!.id, amountCents: 100000, reference: "", reason: "Paid twice" }));
    expect(refund).toEqual({ cents: 100000, onItsWay: true, arrivesOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect((await refundsOn(id))[0]).toMatchObject({ status: "pending", method: "bank_transfer", settlesOn: refund.arrivesOn });
    const [mail] = mails((await read(id)).number!);
    expect(mail!.text).toMatch(/It should reach your bank by \w+ \d+, \d{4}\./);
    // Not before its day, and once.
    expect(await workRefunds(firmId)).toBe(0);
    ok(await advanceBillingClock({ days: 7 }));
    expect((await refundsOn(id))[0]).toMatchObject({ status: "succeeded" });
    expect((await read(id)).events.filter((e) => e.type === "refund_succeeded")).toHaveLength(1);
    expect(await settleDueTransfers(firmId)).toBe(0);
  });

  it("one the client's bank refuses stays owed to them until the firm records how it was sent", async () => {
    as("dana");
    const id = await invoice();
    await payByCard(id, "4000000000005126");
    const [payment] = await paymentsOn(id);
    expect(payment).toMatchObject({ status: "succeeded", cardLast4: "5126" });
    const { refund } = ok(await refundPayment(id, key(), { paymentId: payment!.id, amountCents: 30000, reference: "", reason: "Overpaid" }));
    expect(refund.onItsWay).toBe(true);
    const sent = async () => (await refundsOn(id))[0]!;
    const early = await recordRefundSent((await sent()).id, { method: "check", reference: "", sentOn: (await sent()).refundedOn });
    expect(early).toEqual({ ok: false, message: "This refund no longer needs recording. Reload to see it." });
    ok(await advanceBillingClock({ days: 7 }));
    expect(await sent()).toMatchObject({ status: "failed", failureMessage: "The client's bank refused the refund." });
    expect(await read(id)).toMatchObject({ amountPaidCents: 70000, amountDueCents: 30000 });
    const list = (await asViewer((q, v) => readPaymentsOn(q, v.firm.id))).rows;
    expect(list.find((p) => p.id === payment!.id)).toMatchObject({ refundedCents: 30000, refundNotSentCents: 30000 });
    // The client is told it is on its way: the firm still owes it to them.
    expect(await readPayPage(payLinkToken(id), false)).toMatchObject({ refunds: [{ status: "pending", amountCents: 30000 }] });

    const { id: refundId, refundedOn } = await sent();
    expect(await recordRefundSent(refundId, { method: "check", reference: "", sentOn: "2020-01-02" })).toEqual({ ok: false, message: "The date sent can't be before the refund was made, or after today." });
    as("priya");
    expect(await recordRefundSent(refundId, { method: "check", reference: "", sentOn: refundedOn })).toMatchObject({ ok: false });
    as("dana");
    ok(await recordRefundSent(refundId, { method: "check", reference: "1042", sentOn: refundedOn }));
    expect(await sent()).toMatchObject({ status: "succeeded", method: "check", reference: "1042" });
  });

  it("one written down but never sent is taken up by the next billing run", async () => {
    as("dana");
    const id = await invoice();
    await payByCard(id, "4242424242424242");
    const [payment] = await paymentsOn(id);
    await db.asMember(dana, (q) =>
      q.query("select 1 from public.refund_create($1, $2, $3::jsonb)", [id, key(), JSON.stringify({ reason: "Asked for it", refunds: [{ payment_id: payment!.id, amount_cents: 5000 }] })]),
    );
    expect((await refundsOn(id))[0]).toMatchObject({ status: "pending", settlesOn: null });
    // Nobody is told of it before the processor has it.
    const queued = async () => (await db.asServer((q) => q.query("select 1 from public.email_outbox where invoice_id = $1 and kind = 'refund'", [id]))).rows.length;
    expect(await queued()).toBe(0);
    expect(await workRefunds(null)).toBe(1);
    expect((await refundsOn(id))[0]).toMatchObject({ status: "succeeded" });
    expect(await queued()).toBe(1);
    expect(await workRefunds(null)).toBe(0);
  });
});

describe("a refund the firm sends itself", () => {
  it("a check out of trust is recorded as sent, comes out of trust, and emails nobody", async () => {
    as("dana");
    const id = await invoice();
    const today = await asViewer(async (q, v) => (await q.query<{ d: string }>("select private.billing_today($1)::text as d", [v.firm.id])).rows[0]!.d);
    ok(await recordPayment(id, key(), { amountCents: 50000, method: "check", destination: "trust", reference: "Check 881", receivedOn: today }));
    const [payment] = await paymentsOn(id);
    const before = await summary();
    expect(ok(await refundPayment(id, key(), { paymentId: payment!.id, amountCents: 50000, reference: "2044", reason: "Matter closed" })).refund).toEqual({ cents: 50000, onItsWay: false, arrivesOn: null });
    expect((await refundsOn(id))[0]).toMatchObject({ status: "succeeded", method: "check", reference: "2044", fromAccount: "trust", toTrust: false });
    expect((await summary()).refundedFromTrustThisMonthCents).toBe(before.refundedFromTrustThisMonthCents + 50000);
    expect(mails((await read(id)).number!)).toEqual([]);
  });
});

describe("the processor's refund events", () => {
  const send = (event: object, at = Date.now() / 1000) => {
    const body = JSON.stringify(event);
    return receiveProviderEvent(body, signEvent(body, billingWebhookSecret(process.env), at));
  };
  it("name a refund, not a payment; one nobody has is not found", async () => {
    expect(await send({ id: "evt_1", type: "refund.updated", data: { object: { id: "pi_sim_1", status: "succeeded" } } })).toEqual({ status: 400 });
    expect(await send({ id: "evt_2", type: "payment_intent.succeeded", data: { object: { id: "re_sim_1" } } })).toEqual({ status: 400 });
    expect(await send({ id: "evt_3", type: "refund.updated", data: { object: { id: "re_sim_nobody", status: "succeeded" } } })).toEqual({ status: 404 });
    expect(await send({ id: "evt_4", type: "refund.created", data: { object: { id: "re_sim_nobody", status: "pending" } } })).toEqual({ status: 200, outcome: "ignored" });
  });
});
