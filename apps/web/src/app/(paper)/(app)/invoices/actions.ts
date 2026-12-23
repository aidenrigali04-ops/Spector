"use server";

import { LINE_KINDS, MAX_CENTS, parseTerms } from "@spector/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { DraftInput } from "@/lib/billing";
import { readInvoiceOn } from "@/server/billing/invoice";
import { storedInvoicePdf } from "@/server/billing/pdf";
import { row, tryAsViewer, type DbError } from "@/server/sql";

/*
 * What a person does to an invoice (M5, slice 1): start a draft on a matter, save it, delete it, finalize it,
 * and, once it is finalized, void it, mark it uncollectible or duplicate it. Every one calls a database function
 * as the signed-in member; the database decides who may, adds up the money and takes the number. An invoice the
 * person can't see answers exactly as one that doesn't exist.
 */

export type Done<T = object> = ({ ok: true } & T) | { ok: false; message: string; stale?: true };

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
});
const Draft = z.object({
  terms: z.string().refine((t) => parseTerms(t) !== null),
  memo: z.string().max(2000),
  footer: z.string().max(2000),
  discount: z
    .union([z.object({ kind: z.literal("percent"), basisPoints: z.number().int().min(0).max(10000) }), z.object({ kind: z.literal("amount"), cents: z.number().int().min(0).max(MAX_CENTS) })])
    .nullable(),
  recipients: z
    .array(z.object({ kind: z.enum(["to", "cc"]), name: z.string().trim().max(200), email: z.string().trim().max(320).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/) }))
    .max(20),
  lines: z.array(Line).max(500),
});

/** A refusal as the person reads it. Missing and walled are 23503; a rule the invoice breaks is 23514. */
function refusal(error: DbError, what: string): { ok: false; message: string; stale?: true } {
  const said = error.message ?? "";
  if (error.code === "23503") return { ok: false, message: GONE };
  if (error.code === "SP409") return { ok: false, message: STALE, stale: true };
  if (error.code === "SP410") return { ok: false, message: "This invoice was already finalized. Reload to see it." };
  if (error.code === "42501") return { ok: false, message: "This invoice needs the approval of the matter's lead attorney, an admin or the owner." };
  if (error.code === "23514") {
    if (/at least one line/.test(said)) return { ok: false, message: "Add at least one line before finalizing." };
    if (/less than nothing/.test(said)) return { ok: false, message: "The total is below $0.00. Remove a credit or lower the discount." };
    if (/99,999,999\.99/.test(said)) return { ok: false, message: "An invoice holds up to $99,999,999.99." };
    if (/due date is not before/.test(said)) return { ok: false, message: "The due date is before today. Choose a later date or other terms." };
    if (/does not change|keeps its|never deleted/.test(said)) return { ok: false, message: "This invoice was finalized and can't be changed. Reload to see it." };
    if (/payment on it/.test(said)) return { ok: false, message: "An invoice with a payment on it can't be voided." };
    if (/still processing/.test(said)) return { ok: false, message: "A payment on this invoice is still processing, so it can't be voided now." };
    if (/only an open/.test(said)) return { ok: false, message: "This invoice's status changed. Reload to see it." };
    if (/reason/.test(said)) return { ok: false, message: "Say why, in up to 500 characters." };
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
): Promise<Done<{ version: number; lineAmounts: number[]; subtotalCents: number; discountCents: number; totalCents: number }>> {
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
  }));
  const { data, error } = await tryAsViewer(async (q) => {
    const saved = await row<{ version: number; subtotalCents: number; discountCents: number; totalCents: number }>(
      q,
      `select version, subtotal_cents as "subtotalCents", discount_cents as "discountCents", total_cents as "totalCents"
       from public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)`,
      [id, version, JSON.stringify(fields), JSON.stringify(lines)],
    );
    const amounts = await q.query<{ a: number }>("select amount_cents as a from public.invoice_lines where invoice_id = $1 order by position", [id]);
    return { ...saved!, lineAmounts: amounts.rows.map((r) => Number(r.a)) };
  });
  if (error) return refusal(error, "save a draft invoice");
  return {
    ok: true,
    version: data.version,
    lineAmounts: data.lineAmounts,
    subtotalCents: Number(data.subtotalCents),
    discountCents: Number(data.discountCents),
    totalCents: Number(data.totalCents),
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
 * number. `version` is the draft's version as reviewed: a draft saved since then is refused. The PDF is then drawn and stored; if that fails the invoice is still finalized, and its first download
 * stores it.
 */
export async function finalizeInvoice(id: string, key: string, version: number): Promise<Done<{ number: string }>> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  if (!Id.safeParse(key).success || !Number.isInteger(version)) return { ok: false, message: FAILED };
  const { data, error } = await tryAsViewer((q) => row<{ number: string }>(q, "select number from public.invoice_finalize($1, $2, $3)", [id, key, version]));
  if (error) return refusal(error, "finalize an invoice");
  const stored = await tryAsViewer(async (q, v) => {
    const invoice = await readInvoiceOn(q, v.firm.id, id);
    if (invoice && !invoice.hasPdf) await storedInvoicePdf(q, v.firm.id, invoice);
  });
  if (stored.error) console.error("[spector] An invoice was finalized but its PDF wasn't stored", stored.error.code, stored.error.message);
  revalidatePath("/invoices");
  return { ok: true, number: data!.number };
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
