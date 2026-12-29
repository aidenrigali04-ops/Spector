"use server";

import { CREDIT_REASONS, MAX_CENTS } from "@spector/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { readCreditNotesOn } from "@/server/billing/credit-notes";
import { deliverDueEmail, emailOn } from "@/server/billing/email";
import { readInvoiceOn } from "@/server/billing/invoice";
import { storedCreditNotePdf } from "@/server/billing/pdf";
import { row, tryAsViewer, type DbError } from "@/server/sql";
import type { Done } from "./actions";

/*
 * Correcting an invoice that was already issued (M5, slice 4): a credit note against what is still owed, and revising
 * it (void and replace). The database checks who may, how much, and what state the invoice is in.
 */

const GONE = "This invoice was deleted, or you no longer have access to it.";
const FAILED = "Something went wrong. Try again.";
const CHANGED = "This invoice changed while you were working. Reload to see it.";

const Id = z.uuid();
const Credit = z.object({
  reason: z.enum(CREDIT_REASONS),
  note: z.string().trim().max(1000),
  lines: z
    .array(z.object({ invoiceLineId: Id.nullable(), description: z.string().trim().max(2000), amountCents: z.number().int().min(1).max(MAX_CENTS) }))
    .min(1)
    .max(500),
});
export type CreditNoteInput = z.infer<typeof Credit>;

function refusal(error: DbError, what: string): { ok: false; message: string } {
  const said = error.message ?? "";
  if (error.code === "23503") return { ok: false, message: GONE };
  if (error.code === "SP403") return { ok: false, message: "Only the matter's lead attorney, an admin or the owner can do that." };
  if (error.code === "23514") {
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
export async function issueCreditNote(invoiceId: string, key: string, input: CreditNoteInput): Promise<Done<{ id: string; number: string }>> {
  if (!Id.safeParse(invoiceId).success) return { ok: false, message: GONE };
  if (!Id.safeParse(key).success) return { ok: false, message: FAILED };
  const read = Credit.safeParse(input);
  if (!read.success) return { ok: false, message: "Check the credit note's lines and amounts." };
  const c = read.data;
  const fields = {
    reason: c.reason,
    note: c.note || null,
    lines: c.lines.map((l) => ({ invoice_line_id: l.invoiceLineId, description: l.description, amount_cents: l.amountCents })),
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
  revalidatePath("/invoices");
  return { ok: true, ...data! };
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
