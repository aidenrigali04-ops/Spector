"use server";

import { MAX_CENTS, RECORDED_METHODS } from "@spector/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runBillingEmail } from "@/server/billing/email";
import { readInvoiceOn } from "@/server/billing/invoice";
import { workDisputes } from "@/server/billing/disputes";
import { advanceClockOn, registerPayLinkOn, settleDueTransfers, simulatedClockOn, workRefunds } from "@/server/billing/payments";
import { storedInvoicePdf } from "@/server/billing/pdf";
import { viewOnlyWords } from "@/server/crm/view-only";
import { row, tryAsViewer, type DbError } from "@/server/sql";
import type { Done } from "../actions";

/*
 * What the firm does about getting paid (M5, slice 3a): record a payment received outside Spector (QuickBooks'
 * Receive payment), make an invoice's payment link, and, on this computer only, move the simulated billing clock.
 * The database checks who may, the amount against what is due, and the trust rules.
 */

const GONE = "This invoice was deleted, or you no longer have access to it.";
const FAILED = "Something went wrong. Try again.";

const Id = z.uuid();
const Payment = z.object({
  method: z.enum(RECORDED_METHODS),
  amountCents: z.number().int().min(1).max(MAX_CENTS),
  receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reference: z.string().trim().max(200),
  destination: z.enum(["operating", "trust"]),
});
export type RecordPaymentInput = z.infer<typeof Payment>;

function refusal(error: DbError, what: string): { ok: false; message: string } {
  const said = error.message ?? "";
  const looks = viewOnlyWords(error);
  if (looks) return { ok: false, message: looks };
  if (error.code === "23503") return { ok: false, message: GONE };
  if (error.code === "23514") {
    if (/no more than is due/.test(said)) return { ok: false, message: "The amount is more than what's due. Reload to see the invoice as it stands." };
    if (/into operating/.test(said)) return { ok: false, message: "A transfer from trust pays an earned invoice, so it goes into operating." };
    if (/not ahead/.test(said)) return { ok: false, message: "The date received can't be after today." };
    if (/open or uncollectible/.test(said)) return { ok: false, message: "Only an open or uncollectible invoice takes a payment. Reload to see it." };
    if (/draft has no payment link/.test(said)) return { ok: false, message: "Finalize the invoice first." };
  }
  if (error.code === "42501") return { ok: false, message: "Only an admin or the owner can do this." };
  console.error(`[spector] Could not ${what}`, error.code, error.message);
  return { ok: false, message: FAILED };
}

/** Records a payment. The key makes a second press (or a retry) return the first payment, not a second one. */
export async function recordPayment(invoiceId: string, key: string, input: RecordPaymentInput): Promise<Done> {
  if (!Id.safeParse(invoiceId).success) return { ok: false, message: GONE };
  if (!Id.safeParse(key).success) return { ok: false, message: FAILED };
  const read = Payment.safeParse(input);
  if (!read.success) return { ok: false, message: "Check the amount, method and date." };
  const p = read.data;
  if (p.method === "trust_transfer" && p.destination !== "operating") return { ok: false, message: "A transfer from trust pays an earned invoice, so it goes into operating." };
  const fields = { method: p.method, amount_cents: p.amountCents, received_on: p.receivedOn, reference: p.reference || null, destination: p.destination };
  const { error } = await tryAsViewer((q) => row(q, "select 1 as one from public.payment_record($1, $2, $3::jsonb)", [invoiceId, key, JSON.stringify(fields)]));
  if (error) return refusal(error, "record a payment");
  revalidatePath("/invoices");
  return { ok: true };
}

/**
 * The invoice's payment link (its path). Making it stores the issued PDF first, so the client downloads exactly
 * what was issued.
 */
export async function invoicePayLink(invoiceId: string): Promise<Done<{ path: string }>> {
  if (!Id.safeParse(invoiceId).success) return { ok: false, message: GONE };
  const { data, error } = await tryAsViewer(async (q, v) => {
    const invoice = await readInvoiceOn(q, v.firm.id, invoiceId);
    if (!invoice) return null;
    if (invoice.status !== "draft") await storedInvoicePdf(q, v.firm.id, invoice);
    return registerPayLinkOn(q, invoiceId);
  });
  if (error) return refusal(error, "make a payment link");
  if (!data) return { ok: false, message: GONE };
  return { ok: true, path: data };
}

const DAY = 86_400;
const Advance = z.union([z.object({ days: z.union([z.literal(1), z.literal(7)]) }), z.object({ to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })]);

/**
 * Moves this firm's billing clock forward (Stripe's test clocks), then runs billing's scheduled work as
 * `/api/cron/billing` does. On this computer's local database only; an admin's, and never back.
 */
export async function advanceBillingClock(input: { days: 1 | 7 } | { to: string }): Promise<Done<{ settled: number }>> {
  if (!simulatedClockOn(process.env)) return { ok: false, message: "The billing clock moves only on a local database." };
  const read = Advance.safeParse(input);
  if (!read.success) return { ok: false, message: "Choose a later date." };
  const { data, error } = await tryAsViewer(async (q, v) => {
    let seconds: number;
    if ("days" in read.data) seconds = read.data.days * DAY;
    else {
      const today = (await row<{ today: string }>(q, "select private.billing_today($1)::text as today", [v.firm.id]))!.today;
      seconds = Math.round((Date.parse(`${read.data.to}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 1000);
    }
    const admin = (await row<{ ok: boolean }>(q, "select private.is_workspace_admin($1) as ok", [v.firm.id]))?.ok === true;
    return { firmId: v.firm.id, seconds, admin };
  });
  if (!error && !data.admin) return { ok: false, message: "Only an admin moves the billing clock." };
  if (!error) {
    try {
      await advanceClockOn(data.firmId, data.seconds);
    } catch (err) {
      if ((err as { code?: string }).code === "23514") return { ok: false, message: "Choose a date after today, up to 400 days ahead." };
      throw err;
    }
  }
  if (error) return error.code === "23514" ? { ok: false, message: "Choose a date after today, up to 400 days ahead." } : refusal(error, "move the billing clock");
  const settled = await settleDueTransfers(data.firmId);
  await workRefunds(data.firmId);
  await workDisputes(data.firmId);
  // The same day's reminders and receipts, as the scheduled job would send them.
  await runBillingEmail(data.firmId);
  revalidatePath("/invoices");
  return { ok: true, settled };
}
