"use server";

import { MAX_CENTS } from "@spector/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { RetainerSetup } from "@/lib/billing-retainers";
import { deliverDueEmail, emailOn } from "@/server/billing/email";
import { registerRetainerLinkOn, retainerSetupOn } from "@/server/billing/retainers";
import { viewOnlyWords } from "@/server/crm/view-only";
import { row, tryAsViewer, type DbError } from "@/server/sql";
import type { Done } from "../actions";

/*
 * Asking a client for a retainer (M5, Slice 5c), and what is done with the request after. The database checks who may,
 * keeps the amount within what was asked, and puts every payment into trust.
 */

const GONE = "This request isn't there any more, or you no longer have access to it.";
const FAILED = "Something went wrong. Try again.";
const EMAIL_OFF = "Email isn't set up for Spector yet, so nothing was sent. Copy the payment link and send it from your own mail.";

const Id = z.uuid();
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const To = z.array(z.object({ name: z.string().max(200), email: z.string().min(3).max(320) })).max(10);
const Asked = z.object({
  matterId: z.uuid(),
  key: z.uuid(),
  amountCents: z.number().int().min(1).max(MAX_CENTS),
  dueOn: Day,
  note: z.string().trim().max(1000),
  /** Who it is emailed to. Nobody: the firm sends the link itself. */
  to: To,
});
const Received = z.object({
  method: z.enum(["check", "wire", "cash"]),
  amountCents: z.number().int().min(1).max(MAX_CENTS),
  receivedOn: Day,
  reference: z.string().trim().max(200),
});
export type RetainerAsked = z.infer<typeof Asked>;
export type RetainerReceived = z.infer<typeof Received>;

function refusal(error: DbError, what: string): { ok: false; message: string } {
  const said = error.message ?? "";
  const looks = viewOnlyWords(error);
  if (looks) return { ok: false, message: looks };
  if (error.code === "23503") return { ok: false, message: /matter not found/.test(said) ? "This matter isn't there any more, or you can't see its billing." : GONE };
  if (error.code === "23514") {
    if (/closed matter/.test(said)) return { ok: false, message: "This matter is closed. Reopen it to ask for a retainer." };
    if (/within a year/.test(said)) return { ok: false, message: "Choose a day from today to a year from now." };
    if (/each with an email address/.test(said)) return { ok: false, message: "Check the email addresses. A request goes to ten people at most." };
    if (/something left to pay/.test(said)) return { ok: false, message: "There is nothing left to pay on this request. Reload to see it." };
    if (/already on its way/.test(said)) return { ok: false, message: "This request is already being sent. Give it a moment." };
    if (/still processing/.test(said)) return { ok: false, message: "A bank transfer is on its way, so the request can't be canceled until it arrives or fails." };
    if (/stays paid/.test(said)) return { ok: false, message: "This request has been paid. Reload to see it." };
    if (/no more than is left/.test(said)) return { ok: false, message: "The amount is more than what's left to pay. Reload to see the request as it stands." };
    if (/not ahead/.test(said)) return { ok: false, message: "The date received can't be after today." };
    if (/only an open request/.test(said)) return { ok: false, message: "This request no longer takes a payment. Reload to see it." };
  }
  console.error(`[spector] Could not ${what}`, error.code, error.message);
  return { ok: false, message: FAILED };
}

/** Sends what is queued now; whether the request's own newest email went. One that didn't is tried again on its own. */
async function sentNow(firmId: string, retainerId: string): Promise<boolean> {
  try {
    await deliverDueEmail(firmId);
    const after = await tryAsViewer((q) =>
      row<{ status: string }>(q, "select o.status from public.email_outbox o where o.retainer_id = $1 and o.kind = 'retainer' order by o.created_at desc limit 1", [retainerId]),
    );
    return after.data?.status === "sent";
  } catch (err) {
    console.error("[spector] A retainer request was queued but not sent yet", err);
    return false;
  }
}

/** What asking on this matter starts from. */
export async function retainerSetup(matterId: string): Promise<Done<{ setup: RetainerSetup }>> {
  if (!Id.safeParse(matterId).success) return { ok: false, message: FAILED };
  const { data, error } = await tryAsViewer((q, v) => retainerSetupOn(q, v.firm.id, matterId));
  if (error) return refusal(error, "read what a retainer request starts from");
  return data ? { ok: true, setup: data } : { ok: false, message: "You can't ask for a retainer on this matter." };
}

/**
 * Asks for a retainer. With someone to send it to, it is emailed at once: `sent` is false when the mail server didn't
 * take it, and null when nobody was named. The key makes a second press return the first request.
 */
export async function requestRetainer(input: RetainerAsked): Promise<Done<{ id: string; path: string; sent: boolean | null }>> {
  const read = Asked.safeParse(input);
  if (!read.success) return { ok: false, message: "Check the amount, the day and the email addresses." };
  const { matterId, key, amountCents, dueOn, note, to } = read.data;
  const email = to.length > 0;
  if (email && !emailOn(process.env)) return { ok: false, message: EMAIL_OFF };
  const fields = { amount_cents: amountCents, due_on: dueOn, note: note || null, recipients: to, email };
  const { data, error } = await tryAsViewer(async (q, v) => {
    const made = await row<{ id: string }>(q, "select (public.retainer_ask($1, $2, $3::jsonb)).id::text as id", [matterId, key, JSON.stringify(fields)]);
    return { id: made!.id, path: await registerRetainerLinkOn(q, made!.id), firmId: v.firm.id };
  });
  if (error) return refusal(error, "ask for a retainer");
  const sent = email ? await sentNow(data.firmId, data.id) : null;
  revalidatePath("/invoices/retainers");
  return { ok: true, id: data.id, path: data.path, sent };
}

/** Emails an open request, again or for the first time, to these people from now on. */
export async function sendRetainer(id: string, to: RetainerAsked["to"]): Promise<Done<{ sent: boolean }>> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  if (!emailOn(process.env)) return { ok: false, message: EMAIL_OFF };
  const read = To.min(1).safeParse(to);
  if (!read.success) return { ok: false, message: "Enter at least one email address, and ten at most." };
  const { data, error } = await tryAsViewer(async (q, v) => {
    await q.query("select public.retainer_send($1, $2::jsonb)", [id, JSON.stringify(read.data)]);
    return v.firm.id;
  });
  if (error) return refusal(error, "send a retainer request");
  const sent = await sentNow(data, id);
  revalidatePath("/invoices/retainers");
  return { ok: true, sent };
}

export async function cancelRetainer(id: string): Promise<Done> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  const { error } = await tryAsViewer((q) => q.query("select public.retainer_cancel($1)", [id]));
  if (error) return refusal(error, "cancel a retainer request");
  revalidatePath("/invoices/retainers");
  return { ok: true };
}

/** Records a check, a wire or cash, which went into trust. The key makes a second press return the first payment. */
export async function recordRetainerPayment(id: string, key: string, input: RetainerReceived): Promise<Done> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  if (!Id.safeParse(key).success) return { ok: false, message: FAILED };
  const read = Received.safeParse(input);
  if (!read.success) return { ok: false, message: "Check the amount, method and date." };
  const p = read.data;
  const fields = { method: p.method, amount_cents: p.amountCents, received_on: p.receivedOn, reference: p.reference || null };
  const { error } = await tryAsViewer((q) => row(q, "select 1 as one from public.retainer_payment_record($1, $2, $3::jsonb)", [id, key, JSON.stringify(fields)]));
  if (error) return refusal(error, "record a payment on a retainer request");
  revalidatePath("/invoices/retainers");
  return { ok: true };
}

/** The request's payment link (its path), made to work. */
export async function retainerPayLink(id: string): Promise<Done<{ path: string }>> {
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  const { data, error } = await tryAsViewer((q) => registerRetainerLinkOn(q, id));
  if (error) return refusal(error, "make a retainer request's payment link");
  return { ok: true, path: data };
}
