"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { clientIp } from "@/lib/auth-limits";
import type { PayResult } from "@/lib/billing-pay";
import { deliverDueEmail } from "@/server/billing/email";
import { countPayAttempt, onlinePaymentsOn, readPayPage } from "@/server/billing/payments";
import { isPayLinkToken } from "@/server/billing/pay-link";
import { PayError, paymentProvider, type PaidOn, type PaymentIntent } from "@/server/billing/provider";
import { readRetainerPage } from "@/server/billing/retainers";

/*
 * The pay page's actions, for an invoice or a retainer request (`on`: a link opens only what it was made for). Whoever
 * holds the link pays; the database sets the amount from the invoice or the request and refuses a link that isn't one, one that can't be paid, a second payment while one is on its way, and an amount other
 * than the one the page showed (`shownCents`). Each payment
 * attempt counts against the address and the link (`PAY_LIMITS`).
 */

const Key = z.uuid();
const Shown = z.number().int().positive();
const LIMITED = "Too many attempts. Wait a few minutes and try again.";
const FAILED = "Something went wrong. Try again.";
const NOT_A_LINK = "This payment link isn't valid.";

const NOT_ONLINE = "Online payment isn't available here yet. Use one of the other ways to pay.";

const paidOn = (on: unknown): PaidOn => (on === "retainer" ? "retainer" : "invoice");

async function allowed(token: string): Promise<string | null> {
  if (!onlinePaymentsOn(process.env)) return NOT_ONLINE;
  if (!isPayLinkToken(token)) return NOT_A_LINK;
  const answer = await countPayAttempt(token, clientIp(await headers(), process.env));
  return answer === "ok" ? null : answer === "limited" ? LIMITED : FAILED;
}

/** A payment that has succeeded queues its receipt; it is sent once the client has their answer. */
function sendReceiptSoon(intent: PaymentIntent): void {
  if (intent.status !== "succeeded") return;
  after(async () => {
    try {
      await deliverDueEmail(null);
    } catch (error) {
      console.error("[spector] A receipt was queued but not sent yet", error);
    }
  });
}

function answerOf(intent: PaymentIntent): PayResult {
  sendReceiptSoon(intent);
  if (intent.status === "failed") return { ok: true, status: "failed", message: intent.failureMessage ?? "The payment failed." };
  if (intent.status === "requires_payment_method") return { ok: false, message: FAILED };
  return { ok: true, status: intent.status, settlesOn: intent.settlesOn };
}

function refused(error: unknown, what: string): PayResult {
  if (error instanceof PayError) return { ok: false, message: error.message, ...(error.reason === "amount_changed" ? { changed: true as const } : {}) };
  console.error(`[spector] Could not ${what}`, error);
  return { ok: false, message: FAILED };
}

/** The client opened the page: on the timeline of what it is for, once a day. Never the client's problem if it fails. */
export async function payPageOpened(token: string): Promise<void> {
  try {
    if (isPayLinkToken(String(token)) && !(await readPayPage(String(token), true))) await readRetainerPage(String(token), true);
  } catch (error) {
    console.error("[spector] Recording a pay page view failed", error);
  }
}

/** Pays by card: only the processor's test cards, in test mode. The number is never stored; its last four are. */
export async function payByCard(token: string, key: string, cardNumber: string, shownCents: number, on: PaidOn = "invoice"): Promise<PayResult> {
  const number = String(cardNumber).replace(/[\s-]/g, "");
  if (!Key.safeParse(key).success || !/^\d{12,19}$/.test(number)) return { ok: false, message: "Check the card number." };
  if (!Shown.safeParse(shownCents).success) return { ok: false, message: FAILED };
  const stop = await allowed(String(token));
  if (stop) return { ok: false, message: stop };
  try {
    return answerOf(await paymentProvider().confirmCard({ on: paidOn(on), token: String(token), key, expectedCents: shownCents }, number));
  } catch (error) {
    return refused(error, "take a card payment");
  }
}

/** The bank's authentication step, answered (test mode shows Complete and Fail, as Stripe's does). */
export async function authenticateCard(token: string, key: string, approved: boolean, on: PaidOn = "invoice"): Promise<PayResult> {
  if (!Key.safeParse(key).success || !isPayLinkToken(String(token))) return { ok: false, message: FAILED };
  if (!onlinePaymentsOn(process.env)) return { ok: false, message: NOT_ONLINE };
  try {
    return answerOf(await paymentProvider().authenticate({ on: paidOn(on), token: String(token), key }, approved === true));
  } catch (error) {
    return refused(error, "finish a card authentication");
  }
}

/** Pays by bank transfer: it processes at once and settles in three business days. */
export async function payByBankTransfer(token: string, key: string, shownCents: number, on: PaidOn = "invoice"): Promise<PayResult> {
  if (!Key.safeParse(key).success || !Shown.safeParse(shownCents).success) return { ok: false, message: FAILED };
  const stop = await allowed(String(token));
  if (stop) return { ok: false, message: stop };
  try {
    return answerOf(await paymentProvider().createIntent({ on: paidOn(on), token: String(token), key, expectedCents: shownCents }, "bank_transfer"));
  } catch (error) {
    return refused(error, "start a bank transfer");
  }
}
