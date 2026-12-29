"use server";

import { CREDIT_REASONS, MAX_CENTS } from "@spector/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { readCreditNotesOn } from "@/server/billing/credit-notes";
import { acceptDisputeOn } from "@/server/billing/disputes";
import { deliverDueEmail, emailOn } from "@/server/billing/email";
import { readInvoiceOn } from "@/server/billing/invoice";
import { workRefunds } from "@/server/billing/payments";
import { storedCreditNotePdf } from "@/server/billing/pdf";
import { viewOnlyWords } from "@/server/crm/view-only";
import { row, rows, tryAsViewer, type DbError } from "@/server/sql";
import type { Done } from "./actions";

/*
 * Correcting an invoice that was already issued (M5, slice 4): a credit note, a refund of money received, revising
 * it (void and replace), and accepting a dispute. The database checks who may, how much, and what state the invoice is in.
 */

const GONE = "This invoice was deleted, or you no longer have access to it.";
const FAILED = "Something went wrong. Try again.";
const CHANGED = "This invoice changed while you were working. Reload to see it.";

const Id = z.uuid();
const RefundPart = z.object({ paymentId: Id, amountCents: z.number().int().min(1).max(MAX_CENTS), reference: z.string().trim().max(200) });
const Credit = z.object({
  reason: z.enum(CREDIT_REASONS),
  note: z.string().trim().max(1000),
  lines: z
    .array(z.object({ invoiceLineId: Id.nullable(), description: z.string().trim().max(2000), amountCents: z.number().int().min(1).max(MAX_CENTS) }))
    .min(1)
    .max(500),
  /** What goes back to the client of money already received: all the credit takes past what is owed. */
  refunds: z.array(RefundPart).max(100).default([]),
  /** What the firm keeps of it instead, as the client's credit for their next invoice. */
  keeps: z.array(z.object({ paymentId: Id, amountCents: z.number().int().min(1).max(MAX_CENTS) })).max(100).default([]),
  /** Of the client's credit this invoice used, what they get back to use again. */
  creditBackCents: z.number().int().min(0).max(MAX_CENTS).default(0),
});
export type CreditNoteInput = z.input<typeof Credit>;

/** Where refunds got to by the time the action answered. */
export interface RefundsSent {
  cents: number;
  /** One or more is with the bank and arrives later, by `arrivesOn` when it is known. */
  onItsWay: boolean;
  arrivesOn: string | null;
}

function refusal(error: DbError, what: string): { ok: false; message: string } {
  const said = error.message ?? "";
  const looks = viewOnlyWords(error);
  if (looks) return { ok: false, message: looks };
  if (error.code === "23503") return { ok: false, message: GONE };
  if (error.code === "SP403") return { ok: false, message: "Only the matter's lead attorney, an admin or the owner can do that." };
  if (error.code === "23514") {
    if (/left of the client's credit/.test(said)) return { ok: false, message: "That's more than is left of this credit. Reload to see it as it stands." };
    if (/goes back to trust/.test(said)) return { ok: false, message: "Money that came from trust can't be kept as credit. It goes back to trust." };
    if (/no more is kept than|only a payment this invoice received is kept|more of the client's credit is given back/.test(said)) return { ok: false, message: CHANGED };
    if (/no more than is left of its payment/.test(said)) return { ok: false, message: "That's more than is left to refund on this payment. Reload to see it as it stands." };
    if (/that key was used for a/.test(said)) return { ok: false, message: "This was already refunded. Reload to see how the invoice stands." };
    if (/only a payment this invoice received/.test(said)) return { ok: false, message: CHANGED };
    if (/did not go through is sent/.test(said)) return { ok: false, message: "This refund no longer needs recording. Reload to see it." };
    if (/on the day it was sent/.test(said)) return { ok: false, message: "The date sent can't be before the refund was made, or after today." };
    if (/refunded money is not voided/.test(said)) return { ok: false, message: "This credit note gave money back to the client, so it can't be voided." };
    if (/refunds? .*(its payments|each payment)|refund's payments|gives back no more than it credits/.test(said)) return { ok: false, message: "Check the refund's amounts." };
    if (/no more than is owed/.test(said)) return { ok: false, message: "That's more than is owed on this invoice now. Reload to see it as it stands." };
    if (/no more than the line/.test(said)) return { ok: false, message: "A line can't be credited for more than it charged, less what was credited before." };
    if (/says what it is for/.test(said)) return { ok: false, message: "Say what the other amount is for." };
    if (/open or uncollectible invoice takes a credit/.test(said)) return { ok: false, message: CHANGED };
    if (/already void/.test(said)) return { ok: false, message: "This credit note is already void. Reload to see it." };
    if (/void credit note is not sent/.test(said)) return { ok: false, message: "This credit note was voided, so it isn't sent." };
    if (/credit note on it/.test(said)) return { ok: false, message: "Void this invoice's credit note first. Its amount comes off once." };
    if (/payment on it/.test(said)) return { ok: false, message: "This invoice has a payment on it, so it's corrected with a credit note instead." };
    if (/still processing/.test(said)) return { ok: false, message: "A bank transfer on this invoice is still processing. Wait for it to arrive." };
    if (/invoice is voided/.test(said)) return { ok: false, message: CHANGED };
    if (/at least one recipient/.test(said)) return { ok: false, message: "This invoice names nobody under Bill to, so there is nobody to send it to." };
    if (/already on its way/.test(said)) return { ok: false, message: "This credit note is already on its way." };
    if (/1,000 characters/.test(said)) return { ok: false, message: "Keep the note to 1,000 characters." };
    if (/reason/.test(said)) return { ok: false, message: "Say why, in up to 500 characters." };
    return { ok: false, message: "Check the credit note's lines and amounts." };
  }
  console.error(`[spector] Could not ${what}`, error.code, error.message);
  return { ok: false, message: FAILED };
}

/**
 * Issues a credit note. The key makes a second press return the first credit note, not another. Its PDF is drawn and
 * kept straight after; if that fails the credit note still stands, and opening the PDF stores it.
 */
export async function issueCreditNote(invoiceId: string, key: string, input: CreditNoteInput): Promise<Done<{ id: string; number: string; refund: RefundsSent | null }>> {
  if (!Id.safeParse(invoiceId).success) return { ok: false, message: GONE };
  if (!Id.safeParse(key).success) return { ok: false, message: FAILED };
  const read = Credit.safeParse(input);
  if (!read.success) return { ok: false, message: "Check the credit note's lines and amounts." };
  const c = read.data;
  const fields = {
    reason: c.reason,
    note: c.note || null,
    lines: c.lines.map((l) => ({ invoice_line_id: l.invoiceLineId, description: l.description, amount_cents: l.amountCents })),
    ...(c.refunds.length > 0 ? { refunds: refundParts(c.refunds) } : {}),
    ...(c.keeps.length > 0 ? { keeps: c.keeps.map((k) => ({ payment_id: k.paymentId, amount_cents: k.amountCents })) } : {}),
    ...(c.creditBackCents > 0 ? { credit_back_cents: c.creditBackCents } : {}),
  };
  const { data, error } = await tryAsViewer((q) =>
    row<{ id: string; number: string }>(q, "select n.id::text as id, n.number from public.credit_note_issue($1, $2, $3::jsonb) n", [invoiceId, key, JSON.stringify(fields)]),
  );
  if (error) return refusal(error, "issue a credit note");
  const stored = await tryAsViewer(async (q, v) => {
    const invoice = await readInvoiceOn(q, v.firm.id, invoiceId);
    const note = (await readCreditNotesOn(q, invoiceId)).find((n) => n.id === data!.id);
    if (invoice && note) await storedCreditNotePdf(q, v.firm.id, invoice, note);
  });
  if (stored.error) console.error("[spector] A credit note was issued but its PDF wasn't stored", stored.error.code, stored.error.message);
  const refund = c.refunds.length > 0 ? await sendRefunds(invoiceId, key) : null;
  revalidatePath("/invoices");
  return { ok: true, ...data!, refund };
}

const refundParts = (parts: z.infer<typeof RefundPart>[]) => parts.map((r) => ({ payment_id: r.paymentId, amount_cents: r.amountCents, reference: r.reference || null }));

/**
 * After refunds are written down: the processor is asked for the ones it makes, and the client is told of those it
 * took. If either fails the refund still stands, and the next billing run takes it up. Answers how far they got.
 */
async function sendRefunds(invoiceId: string, key: string): Promise<RefundsSent> {
  const read = () =>
    tryAsViewer((q, v) =>
      rows<{ cents: number; status: string; arrives: string | null; firmId: string }>(
        q,
        `select r.amount_cents::float8 as cents, r.status, r.settles_on::text as arrives, r.workspace_id::text as "firmId"
           from public.refunds r where r.workspace_id = $1 and r.invoice_id = $2 and r.idempotency_key = $3`,
        [v.firm.id, invoiceId, key],
      ),
    );
  const before = (await read()).data ?? [];
  if (before.some((r) => r.status === "pending")) {
    try {
      await workRefunds(before[0]!.firmId);
      await deliverDueEmail(before[0]!.firmId);
    } catch (err) {
      console.error("[spector] A refund was written down but not sent yet", err);
    }
  }
  const after = (await read()).data ?? before;
  const waiting = after.filter((r) => r.status === "pending");
  return {
    cents: after.reduce((sum, r) => sum + Number(r.cents), 0),
    onItsWay: waiting.length > 0,
    arrivesOn: waiting.map((r) => r.arrives).filter((d) => d !== null).sort().at(-1) ?? null,
  };
}

const Refund = RefundPart.extend({ reason: z.string().trim().min(1).max(500) });
export type RefundInput = z.infer<typeof Refund>;

/**
 * Refunds a payment the client still owes for: the invoice is owed again by that much. (When they no longer owe it, a
 * credit note goes with the refund: `issueCreditNote`.) The key makes a second press return the first refund.
 */
export async function refundPayment(invoiceId: string, key: string, input: RefundInput): Promise<Done<{ refund: RefundsSent }>> {
  if (!Id.safeParse(invoiceId).success) return { ok: false, message: GONE };
  if (!Id.safeParse(key).success) return { ok: false, message: FAILED };
  const read = Refund.safeParse(input);
  if (!read.success) return { ok: false, message: "Check the amount, and say why in up to 500 characters." };
  const fields = { reason: read.data.reason, refunds: refundParts([read.data]) };
  const { error } = await tryAsViewer((q) => rows(q, "select 1 as one from public.refund_create($1, $2, $3::jsonb)", [invoiceId, key, JSON.stringify(fields)]));
  if (error) return refusal(error, "refund a payment");
  const refund = await sendRefunds(invoiceId, key);
  revalidatePath("/invoices");
  return { ok: true, refund };
}

const CreditRefund = z.object({ amountCents: z.number().int().min(1).max(MAX_CENTS), reason: z.string().trim().min(1).max(500), reference: z.string().trim().max(200) });
export type CreditRefundInput = z.infer<typeof CreditRefund>;

/**
 * Refunds a client's credit they haven't used, to the payment it came from. No invoice changes. The key makes a second
 * press return the first refund.
 */
export async function refundClientCredit(creditId: string, key: string, input: CreditRefundInput): Promise<Done<{ refund: RefundsSent }>> {
  if (!Id.safeParse(creditId).success) return { ok: false, message: "This credit was used or refunded. Reload to see it as it stands." };
  if (!Id.safeParse(key).success) return { ok: false, message: FAILED };
  const read = CreditRefund.safeParse(input);
  if (!read.success) return { ok: false, message: "Check the amount, and say why in up to 500 characters." };
  const fields = { amount_cents: read.data.amountCents, reason: read.data.reason, reference: read.data.reference || null };
  const { data, error } = await tryAsViewer((q) =>
    row<{ invoiceId: string }>(q, `select r.invoice_id::text as "invoiceId" from public.client_credit_refund($1, $2, $3::jsonb) r`, [creditId, key, JSON.stringify(fields)]),
  );
  if (error) return refusal(error, "refund a client's credit");
  const refund = await sendRefunds(data!.invoiceId, key);
  revalidatePath("/invoices");
  return { ok: true, refund };
}

/**
 * Accepts a dispute: the client's bank keeps the money and the invoice is owed again. (Answering one carries files, so
 * it goes through `/api/billing/disputes/[id]/answer`.)
 */
export async function acceptDispute(disputeId: string): Promise<Done> {
  if (!Id.safeParse(disputeId).success) return { ok: false, message: GONE };
  const r = await acceptDisputeOn(disputeId);
  if (r.ok) revalidatePath("/invoices");
  return r.ok ? { ok: true } : r;
}

const Sent = z.object({ method: z.enum(["check", "wire", "cash"]), reference: z.string().trim().max(200), sentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
export type RefundSentInput = z.infer<typeof Sent>;

/** Records how the firm sent a refund that the client's bank refused. */
export async function recordRefundSent(refundId: string, input: RefundSentInput): Promise<Done> {
  if (!Id.safeParse(refundId).success) return { ok: false, message: GONE };
  const read = Sent.safeParse(input);
  if (!read.success) return { ok: false, message: "Check the method, date and number." };
  const s = read.data;
  const { error } = await tryAsViewer((q) =>
    row(q, "select 1 as one from public.refund_record_sent($1, $2::jsonb)", [refundId, JSON.stringify({ method: s.method, reference: s.reference || null, sent_on: s.sentOn })]),
  );
  if (error) return refusal(error, "record a refund");
  revalidatePath("/invoices");
  return { ok: true };
}

/** Voids a credit note: its amount is owed again. */
export async function voidCreditNote(creditNoteId: string, reason: string): Promise<Done> {
  if (!Id.safeParse(creditNoteId).success) return { ok: false, message: GONE };
  const why = reason.trim();
  if (why.length < 1 || why.length > 500) return { ok: false, message: "Say why, in up to 500 characters." };
  const { error } = await tryAsViewer((q) => row(q, "select 1 as one from public.credit_note_void($1, $2)", [creditNoteId, why]));
  if (error) return refusal(error, "void a credit note");
  revalidatePath("/invoices");
  return { ok: true };
}

/** Emails a credit note, with its PDF, to the invoice's recipients. `sent` is false when the mail server didn't take it yet. */
export async function sendCreditNote(creditNoteId: string): Promise<Done<{ sent: boolean }>> {
  if (!Id.safeParse(creditNoteId).success) return { ok: false, message: GONE };
  if (!emailOn(process.env)) return { ok: false, message: "Email isn't set up for Spector yet, so nothing was sent. Download the PDF and send it from your own mail." };
  const { data, error } = await tryAsViewer(async (q, v) => ({
    outboxId: (await row<{ id: string }>(q, "select public.credit_note_send($1)::text as id", [creditNoteId]))!.id,
    firmId: v.firm.id,
  }));
  if (error) return refusal(error, "send a credit note");
  let sent = false;
  try {
    await deliverDueEmail(data.firmId);
    const after = await tryAsViewer((q) => row<{ status: string }>(q, "select o.status from public.email_outbox o where o.id = $1", [data.outboxId]));
    sent = after.data?.status === "sent";
  } catch (err) {
    console.error("[spector] A credit note was queued but not sent yet", err);
  }
  revalidatePath("/invoices");
  return { ok: true, sent };
}

/** Voids an invoice and opens its replacement, a linked draft with the same lines. Returns the draft's id. */
export async function reviseInvoice(id: string, reason: string): Promise<Done<{ id: string }>> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  const why = reason.trim();
  if (why.length < 1 || why.length > 500) return { ok: false, message: "Say why, in up to 500 characters." };
  const { data, error } = await tryAsViewer((q) => row<{ id: string }>(q, "select id::text as id from public.invoice_revise($1, $2)", [id, why]));
  if (error) return refusal(error, "revise an invoice");
  revalidatePath("/invoices");
  return { ok: true, id: data!.id };
}
