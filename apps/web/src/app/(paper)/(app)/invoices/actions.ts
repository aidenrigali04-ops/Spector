"use server";

import { LINE_KINDS, MAX_CENTS, MAX_TAX_PPM, parseTerms, type PrebillFinding } from "@spector/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { DraftInput } from "@/lib/billing";
import { draftBudgetOn, type MatterBudget } from "@/server/billing/budget";
import { clientCreditAvailableOn, hasClientCredit } from "@/server/billing/client-credit";
import { deliverDueEmail, emailOn } from "@/server/billing/email";
import { readInvoiceOn } from "@/server/billing/invoice";
import { storedInvoicePdf } from "@/server/billing/pdf";
import { prebillCheckOn } from "@/server/billing/prebill";
import { viewOnlyWords } from "@/server/crm/view-only";
import { row, tryAsViewer, type DbError } from "@/server/sql";

/*
 * What a person does to an invoice (M5, slice 1): start a draft on a matter, save it, delete it, finalize it,
 * and, once it is finalized, void it, mark it uncollectible or duplicate it. Every one calls a database function
 * as the signed-in member; the database decides who may, adds up the money and takes the number. An invoice the
 * person can't see answers exactly as one that doesn't exist.
 */

export type Done<T = object> = ({ ok: true } & T) | { ok: false; message: string; stale?: true; creditChanged?: true };

const GONE = "This invoice was deleted, or you no longer have access to it.";
const FAILED = "Something went wrong. Try again.";
const STALE = "This draft changed in another tab. Reload to see it.";

const Id = z.uuid();
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Line = z.object({
  kind: z.enum(LINE_KINDS),
  entryDate: Day.nullable(),
  timekeeperId: Id.nullable(),
  description: z.string().max(2000),
  minutes: z.number().int().min(0).max(100000).nullable(),
  quantity: z.number().int().min(0).max(100000).nullable(),
  rateCents: z.number().int().min(-MAX_CENTS).max(MAX_CENTS),
  timeEntryId: Id.nullable().optional(),
  expenseId: Id.nullable().optional(),
  noCharge: z.boolean().optional(),
  writeDownCents: z.number().int().min(0).max(MAX_CENTS).optional(),
  adjustNote: z.string().max(500).optional(),
  taskCode: z.string().regex(/^[A-Z]\d{3}$/).nullable().optional(),
  activityCode: z.string().regex(/^[A-Z]\d{3}$/).nullable().optional(),
  taxed: z.boolean().optional(),
});
const Draft = z.object({
  terms: z.string().refine((t) => parseTerms(t) !== null),
  memo: z.string().max(2000),
  footer: z.string().max(2000),
  discount: z
    .union([z.object({ kind: z.literal("percent"), basisPoints: z.number().int().min(0).max(10000) }), z.object({ kind: z.literal("amount"), cents: z.number().int().min(0).max(MAX_CENTS) })])
    .nullable(),
  tax: z.object({ rateId: Id, ppm: z.number().int().min(1).max(MAX_TAX_PPM) }).nullable().optional(),
  recipients: z
    .array(z.object({ kind: z.enum(["to", "cc"]), name: z.string().trim().max(200), email: z.string().trim().max(320).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/) }))
    .max(20),
  lines: z.array(Line).max(500),
});

/** A refusal as the person reads it. Missing and walled are 23503; a rule the invoice breaks is 23514. */
function refusal(error: DbError, what: string): { ok: false; message: string; stale?: true; creditChanged?: true } {
  const said = error.message ?? "";
  const looks = viewOnlyWords(error);
  if (looks) return { ok: false, message: looks };
  if (error.code === "23503") return { ok: false, message: GONE };
  // The editor stays open: another choice under Tax saves.
  if (error.code === "SP409" && /tax rate changed/.test(said)) return { ok: false, message: "That tax rate changed since you opened this draft. Choose another under Tax, or reload to see the new one." };
  if (error.code === "SP409") return { ok: false, message: STALE, stale: true };
  if (error.code === "SP412") return { ok: false, message: "The client's credit changed since you opened this review. Check the total due, then finalize.", creditChanged: true };
  if (error.code === "SP403") return { ok: false, message: "Only the matter's lead attorney, an admin or the owner can do that." };
  if (error.code === "SP410") return { ok: false, message: "This invoice was already finalized. Reload to see it." };
  if (error.code === "42501") return { ok: false, message: "This invoice needs the approval of the matter's lead attorney, an admin or the owner." };
  if (error.code === "23514") {
    if (/at least one line/.test(said)) return { ok: false, message: "Add at least one line before finalizing." };
    if (/less than nothing/.test(said)) return { ok: false, message: "The total is below $0.00. Remove a credit or lower the discount." };
    if (/99,999,999\.99/.test(said)) return { ok: false, message: "An invoice holds up to $99,999,999.99." };
    if (/due date is not before/.test(said)) return { ok: false, message: "The due date is before today. Choose a later date or other terms." };
    if (/does not change|keeps its|never deleted/.test(said)) return { ok: false, message: "This invoice was finalized and can't be changed. Reload to see it." };
    if (/credit note on it/.test(said)) return { ok: false, message: "Void this invoice's credit note first, then void the invoice." };
    if (/payment on it/.test(said)) return { ok: false, message: "An invoice with a payment on it can't be voided." };
    if (/still processing/.test(said)) return { ok: false, message: "A payment on this invoice is still processing, so it can't be voided now." };
    if (/only an open invoice is sent/.test(said)) return { ok: false, message: "Only an open invoice can be sent. Reload to see its status." };
    if (/only an open/.test(said)) return { ok: false, message: "This invoice's status changed. Reload to see it." };
    if (/at least one recipient/.test(said)) return { ok: false, message: "This invoice names nobody under Bill to, so there is nobody to send it to." };
    if (/already on its way/.test(said)) return { ok: false, message: "This invoice is already on its way." };
    if (/up to 1,000 characters/.test(said)) return { ok: false, message: "Keep the note to 1,000 characters." };
    if (/up to eight steps/.test(said)) return { ok: false, message: "Choose up to eight reminder steps." };
    if (/reason/.test(said)) return { ok: false, message: "Say why, in up to 500 characters." };
    if (/does not need approval/.test(said)) return { ok: false, message: "This draft doesn't need approval now. Reload to see it." };
    if (/takes a note/.test(said)) return { ok: false, message: "Add a note, in up to 500 characters." };
    if (/only recorded time or an expense/.test(said)) return { ok: false, message: "Only recorded time or an expense can move to another matter." };
    if (/already on this matter/.test(said)) return { ok: false, message: "That work is already on this matter. Choose another." };
    if (/no write-down splits/.test(said)) return { ok: false, message: "Take the write-down off this line before splitting it." };
    if (/differ from its recorded time/.test(said)) return { ok: false, message: "This line's hours differ from the time recorded for it. Set the hours back to the recorded time, then split." };
    if (/bill more than the line/.test(said)) return { ok: false, message: "Those parts would bill more than the line does. Split on the firm's billing increment." };
    if (/up to 500 lines/.test(said)) return { ok: false, message: "An invoice has up to 500 lines." };
    if (/shorter than the line/.test(said)) return { ok: false, message: "The first part must be shorter than the whole line." };
    if (/invoice_lines_adjustment/.test(said)) return { ok: false, message: "A write-down can't be more than the line's amount." };
    return { ok: false, message: "Something on this invoice isn't valid. Check the lines, the discount and the recipients." };
  }
  console.error(`[spector] Could not ${what}`, error.code, error.message);
  return { ok: false, message: FAILED };
}

/** Starts a draft on a matter and returns its id. */
export async function createInvoiceDraft(matterId: string): Promise<Done<{ id: string }>> {
  const matter = Id.safeParse(matterId);
  if (!matter.success) return { ok: false, message: "Choose a matter." };
  const { data, error } = await tryAsViewer((q) => row<{ id: string }>(q, "select id::text as id from public.invoice_create_draft($1)", [matter.data]));
  if (error) return error.code === "23503" ? { ok: false, message: "This matter wasn't found, or you can't bill on it." } : refusal(error, "start an invoice");
  revalidatePath("/invoices");
  return { ok: true, id: data!.id };
}

/** Saves a draft if `version` is still its version. Returns the new version and the totals the database added up. */
export async function saveInvoiceDraft(
  id: string,
  version: number,
  input: DraftInput,
): Promise<Done<{ version: number; lineAmounts: number[]; subtotalCents: number; discountCents: number; totalCents: number; budget: MatterBudget | null }>> {
  const parsed = Draft.safeParse(input);
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  if (!parsed.success || !Number.isInteger(version)) {
    const where = parsed.success ? "" : String(parsed.error.issues[0]?.path[0] ?? "");
    return { ok: false, message: where === "recipients" ? "Check the bill-to addresses: each needs a valid email." : "Something on this invoice isn't valid. Check the lines and the discount." };
  }
  const d = parsed.data;
  const fields = {
    terms: d.terms,
    memo: d.memo.trim(),
    footer: d.footer.trim(),
    discount: d.discount === null ? null : { kind: d.discount.kind, value: d.discount.kind === "percent" ? d.discount.basisPoints : d.discount.cents },
    recipients: d.recipients,
    ...(d.tax === undefined ? {} : { tax: d.tax === null ? null : { rate_id: d.tax.rateId, ppm: d.tax.ppm } }),
  };
  const lines = d.lines.map((l) => ({
    kind: l.kind,
    entry_date: l.kind === "time" ? l.entryDate : null,
    timekeeper_id: l.kind === "time" ? l.timekeeperId : null,
    description: l.description.trim(),
    minutes: l.kind === "time" ? (l.minutes ?? 0) : null,
    quantity: l.kind === "time" ? null : (l.quantity ?? 1),
    rate_cents: l.rateCents,
    // The work a line bills: the database checks it is this matter's, unbilled and not on another invoice.
    time_entry_id: l.kind === "time" ? (l.timeEntryId ?? null) : null,
    expense_id: l.kind === "expense" ? (l.expenseId ?? null) : null,
    // Pre-bill review: the database keeps the full amount beside what is billed.
    no_charge: l.kind !== "adjustment" && l.noCharge === true,
    write_down_cents: l.kind !== "adjustment" && !l.noCharge ? (l.writeDownCents ?? 0) : 0,
    adjust_note: l.adjustNote?.trim() || null,
    // Named here, a line has these and not its time entry's, none included. Left out, it has its entry's.
    task_code: l.kind === "time" ? l.taskCode : null,
    activity_code: l.kind === "time" ? l.activityCode : null,
    taxed: l.taxed !== false,
  }));
  const { data, error } = await tryAsViewer(async (q) => {
    const saved = await row<{ version: number; matterId: string; subtotalCents: number; discountCents: number; totalCents: number }>(
      q,
      `select version, matter_id::text as "matterId", subtotal_cents as "subtotalCents", discount_cents as "discountCents", total_cents as "totalCents"
       from public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)`,
      [id, version, JSON.stringify(fields), JSON.stringify(lines)],
    );
    const amounts = await q.query<{ a: number }>("select amount_cents as a from public.invoice_lines where invoice_id = $1 order by position", [id]);
    // What this draft does to its matter's fee budget, so the editor's line about it keeps up.
    return { ...saved!, lineAmounts: amounts.rows.map((r) => Number(r.a)), budget: await draftBudgetOn(q, saved!.matterId) };
  });
  if (error) return refusal(error, "save a draft invoice");
  return {
    ok: true,
    version: data.version,
    lineAmounts: data.lineAmounts,
    subtotalCents: Number(data.subtotalCents),
    discountCents: Number(data.discountCents),
    totalCents: Number(data.totalCents),
    budget: data.budget,
  };
}

export async function deleteInvoiceDraft(id: string): Promise<Done> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  const { error } = await tryAsViewer((q) => row(q, "select 1 as one from public.invoice_delete_draft($1)", [id]));
  if (error) return refusal(error, "delete a draft invoice");
  revalidatePath("/invoices");
  return { ok: true };
}

/**
 * Finalizes a draft: the database checks who asks, adds up the lines, takes the next number and locks the invoice.
 * `key` is made when the review sheet opens, so a double-click or a retry returns the same invoice and uses one
 * number. `version` is the draft's version as reviewed: a draft saved since then is refused. So is one the client's
 * credit no longer pays `creditCents` of. The PDF is then drawn and stored; if that fails the invoice is still
 * finalized, and its first download stores it.
 */
export async function finalizeInvoice(id: string, key: string, version: number, creditCents?: number): Promise<Done<{ number: string }>> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  if (!Id.safeParse(key).success || !Number.isInteger(version) || (creditCents !== undefined && !Number.isSafeInteger(creditCents))) return { ok: false, message: FAILED };
  const { data, error } = await tryAsViewer(async (q) =>
    creditCents !== undefined && (await hasClientCredit(q))
      ? row<{ number: string }>(q, "select number from public.invoice_finalize($1, $2, $3, $4)", [id, key, version, creditCents])
      : row<{ number: string }>(q, "select number from public.invoice_finalize($1, $2, $3)", [id, key, version]),
  );
  if (error) return refusal(error, "finalize an invoice");
  const stored = await tryAsViewer(async (q, v) => {
    const invoice = await readInvoiceOn(q, v.firm.id, id);
    if (invoice && !invoice.hasPdf) await storedInvoicePdf(q, v.firm.id, invoice);
  });
  if (stored.error) console.error("[spector] An invoice was finalized but its PDF wasn't stored", stored.error.code, stored.error.message);
  revalidatePath("/invoices");
  return { ok: true, number: data!.number };
}

/** The client's credit a draft can use now. Another invoice may have used it since the editor opened. */
export async function draftCredit(id: string): Promise<Done<{ cents: number }>> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  const { data, error } = await tryAsViewer((q) => clientCreditAvailableOn(q, id));
  if (error) return refusal(error, "read a client's credit");
  return { ok: true, cents: data };
}

/** What the pre-bill check finds on a saved draft, read afresh for each review. */
export async function checkDraft(id: string): Promise<Done<{ findings: PrebillFinding[] }>> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  const { data, error } = await tryAsViewer((q) => prebillCheckOn(q, id));
  if (error) return refusal(error, "check a draft");
  return data ? { ok: true, findings: data } : { ok: false, message: GONE };
}

export async function voidInvoice(id: string, reason: string): Promise<Done> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  const why = reason.trim();
  if (why.length < 1 || why.length > 500) return { ok: false, message: "Say why, in up to 500 characters." };
  const { error } = await tryAsViewer((q) => row(q, "select 1 as one from public.invoice_void($1, $2)", [id, why]));
  if (error) return refusal(error, "void an invoice");
  revalidatePath("/invoices");
  return { ok: true };
}

export async function markInvoiceUncollectible(id: string): Promise<Done> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  const { error } = await tryAsViewer((q) => row(q, "select 1 as one from public.invoice_mark_uncollectible($1)", [id]));
  if (error) return refusal(error, "mark an invoice uncollectible");
  revalidatePath("/invoices");
  return { ok: true };
}

/** A new draft with the same lines, recipients, terms, memo, footer and discount. */
export async function duplicateInvoice(id: string): Promise<Done<{ id: string }>> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  const { data, error } = await tryAsViewer((q) => row<{ id: string }>(q, "select id::text as id from public.invoice_duplicate($1)", [id]));
  if (error) return refusal(error, "duplicate an invoice");
  revalidatePath("/invoices");
  return { ok: true, id: data!.id };
}

/* Pre-bill review and approval (M5, slice 2b). Each names the draft's version, so a draft changed since is refused. */

const Note = z.string().trim().max(500);

/** Asks the matter's lead attorney to approve the draft, with an optional note. */
export async function requestInvoiceApproval(id: string, version: number, note: string): Promise<Done> {
  const said = Note.safeParse(note);
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  if (!said.success || !Number.isInteger(version)) return { ok: false, message: "Keep the note to 500 characters." };
  const { error } = await tryAsViewer((q) => row(q, "select 1 as one from public.invoice_request_approval($1, $2, $3)", [id, version, said.data || null]));
  if (error) return refusal(error, "ask for an invoice's approval");
  revalidatePath("/invoices");
  return { ok: true };
}

/** Approves the draft as it stands: billing staff can then finalize it. A later change needs approval again. */
export async function approveInvoice(id: string, version: number): Promise<Done> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  if (!Number.isInteger(version)) return { ok: false, message: FAILED };
  const { error } = await tryAsViewer((q) => row(q, "select 1 as one from public.invoice_approve($1, $2)", [id, version]));
  if (error) return refusal(error, "approve an invoice");
  revalidatePath("/invoices");
  return { ok: true };
}

/** Sends the draft back to whoever prepared it, saying what to change. */
export async function returnInvoice(id: string, version: number, note: string): Promise<Done> {
  const said = Note.min(1).safeParse(note);
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  if (!said.success || !Number.isInteger(version)) return { ok: false, message: "Say what to change, in up to 500 characters." };
  const { error } = await tryAsViewer((q) => row(q, "select 1 as one from public.invoice_return($1, $2, $3)", [id, version, said.data]));
  if (error) return refusal(error, "send an invoice back");
  revalidatePath("/invoices");
  return { ok: true };
}

const Position = z.number().int().min(0).max(499);
const LINE_AT = "(select l.id from public.invoice_lines l where l.invoice_id = $1 and l.position = $3)";

/** Moves a line's recorded time or expense to another matter: it leaves this draft and is unbilled there. */
export async function moveInvoiceLine(id: string, version: number, position: number, matterId: string, note: string): Promise<Done> {
  const said = Note.min(1).safeParse(note);
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  if (!Id.safeParse(matterId).success) return { ok: false, message: "Choose a matter." };
  if (!said.success) return { ok: false, message: "Add a note, in up to 500 characters." };
  if (!Number.isInteger(version) || !Position.safeParse(position).success) return { ok: false, message: FAILED };
  const { error } = await tryAsViewer((q) => row(q, `select public.invoice_line_move($1, $2, ${LINE_AT}, $4, $5) as v`, [id, version, position, matterId, said.data]));
  if (error) return error.code === "23503" && /matter not found/.test(error.message ?? "") ? { ok: false, message: "That matter wasn't found, or you can't bill on it." } : refusal(error, "move an invoice line");
  return { ok: true };
}

/** Splits a time line in two; the first part keeps `minutes`. */
export async function splitInvoiceLine(id: string, version: number, position: number, minutes: number): Promise<Done> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  if (!Number.isInteger(version) || !Position.safeParse(position).success) return { ok: false, message: FAILED };
  if (!Number.isInteger(minutes) || minutes < 1) return { ok: false, message: "Enter the first part's hours, like 0.5." };
  const { error } = await tryAsViewer((q) => row(q, `select public.invoice_line_split($1, $2, ${LINE_AT}, $4) as v`, [id, version, position, minutes]));
  if (error) return refusal(error, "split an invoice line");
  return { ok: true };
}

/** Brings the draft's time lines to today's rates. `changed` is false when they already were. */
export async function repriceInvoice(id: string, version: number): Promise<Done<{ changed: boolean }>> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  if (!Number.isInteger(version)) return { ok: false, message: FAILED };
  const { data, error } = await tryAsViewer((q) => row<{ v: number }>(q, "select public.invoice_reprice($1, $2) as v", [id, version]));
  if (error) return refusal(error, "reprice an invoice");
  return { ok: true, changed: Number(data!.v) !== version };
}

/* Sending (M5, slice 3b). */

const EMAIL_OFF = "Email isn't set up for Spector yet, so nothing was sent. Copy the payment link or download the PDF and send it from your own mail.";

/**
 * Emails an open invoice to its recipients, with the PDF and the pay link, and an optional note from the sender.
 * It is queued by the database (who may, and one at a time) and sent straight away; `sent` is false when the mail
 * server didn't take it, in which case it is tried again and the invoice's history says how it went.
 */
export async function sendInvoice(id: string, note: string): Promise<Done<{ sent: boolean }>> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  if (!emailOn(process.env)) return { ok: false, message: EMAIL_OFF };
  const { data, error } = await tryAsViewer(async (q, v) => {
    const made = await row<{ id: string }>(q, "select public.invoice_send($1, $2)::text as id", [id, note.trim() || null]);
    return { outboxId: made!.id, firmId: v.firm.id };
  });
  if (error) return refusal(error, "send an invoice");
  let sent = false;
  try {
    await deliverDueEmail(data.firmId);
    const after = await tryAsViewer((q) => row<{ status: string }>(q, "select o.status from public.email_outbox o where o.id = $1", [data.outboxId]));
    sent = after.data?.status === "sent";
  } catch (err) {
    console.error("[spector] An invoice was queued but not sent yet", err);
  }
  revalidatePath("/invoices");
  return { ok: true, sent };
}

/** Holds back, or lets go again, the reminders for one open invoice. */
export async function pauseInvoiceReminders(id: string, paused: boolean): Promise<Done> {
  if (!Id.safeParse(id).success || typeof paused !== "boolean") return { ok: false, message: GONE };
  const { error } = await tryAsViewer((q) => row(q, "select 1 as one from public.invoice_pause_reminders($1, $2)", [id, paused]));
  if (error) return refusal(error, "pause an invoice's reminders");
  revalidatePath("/invoices");
  return { ok: true };
}
