import "server-only";
import { randomBytes } from "node:crypto";
import { cardLast4, DISPUTED_LAST4, disputeLoses, REFUND_FAILS_LAST4, testCardOutcome } from "@spector/core";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import { firmDbFromEnv } from "@/lib/db";
import { call, pgCode } from "@/server/sql";
import { billingWebhookSecret, signEvent, verifyEventSignature } from "./pay-link";

/*
 * The payment processor (M5, slice 3a), shaped like Stripe's PaymentIntents so Stripe's test keys can take the
 * simulated one's place without the pay page or the database changing:
 *
 *   createIntent  -> stripe.paymentIntents.create, for the amount the database says is due (never the browser's)
 *   confirmCard   -> stripe.paymentIntents.confirm (Stripe Elements sends the card to Stripe; see OPEN-ITEMS)
 *   authenticate  -> the bank's 3-D Secure page, answered
 *   settle        -> the bank transfer's money arriving
 *   refund        -> stripe.refunds.create, for a refund the database has already written down
 *   settleRefund  -> a refund arriving at the client's bank, or coming back from it
 *   submitEvidence -> stripe.disputes.update, with the firm's answer
 *   closeDispute  -> stripe.disputes.close: the firm accepts it, or its time to answer ran out
 *   decideDispute -> the client's bank deciding
 *
 * Whatever happens to a payment, a refund or a dispute reaches Spector as a signed event, applied once by its id
 * (`payment_apply_event`, `refund_apply_event`, `dispute_apply_event`), exactly as Stripe's webhooks would: the simulated processor signs its events and hands
 * them to `receiveProviderEvent`, the receiver `/api/billing/events` runs.
 *
 * Who may act on an intent: whoever holds the pay link and the key the page started it with. Together they play
 * the part of Stripe's client secret: the database returns a key's payment only on the link's own invoice.
 */

type Env = Record<string, string | undefined>;

export type IntentStatus = "requires_payment_method" | "requires_action" | "processing" | "succeeded" | "failed";
export type IntentMethod = "card" | "bank_transfer";

export interface PaymentIntent {
  /** The processor's id (`pi_…`). */
  id: string;
  /** Spector's payment. */
  paymentId: string;
  method: IntentMethod;
  status: IntentStatus;
  amountCents: number;
  /** Bank transfers: the business day the money arrives. */
  settlesOn: string | null;
  cardLast4: string | null;
  failureMessage: string | null;
}

/** What a payment is for: an invoice, or a retainer request, whose money goes into trust. */
export type PaidOn = "invoice" | "retainer";

/** Who started an intent: the pay link's token and the page's idempotency key. */
export interface IntentRef {
  /** What the link is to; an invoice when it isn't said. */
  on?: PaidOn;
  token: string;
  key: string;
  /** What the page showed the client they would pay. A new payment for any other amount is refused. */
  expectedCents?: number;
}

/** A refund the processor is asked to make: Spector's id for it, and how its payment came. */
export interface RefundRef {
  /** The processor's id (`re_…`), written before it is asked, so asking twice can't refund twice. */
  id: string;
  method: IntentMethod;
  cardLast4: string | null;
}

export type ProviderEventType =
  | "payment_intent.processing"
  | "payment_intent.requires_action"
  | "payment_intent.succeeded"
  | "payment_intent.payment_failed"
  | "refund.updated"
  | "refund.failed"
  | "charge.dispute.created"
  | "charge.dispute.updated"
  | "charge.dispute.closed";

export interface PaymentProvider {
  readonly name: "simulated";
  /** No money moves; only the processor's test cards are taken. */
  readonly testMode: boolean;
  createIntent(ref: IntentRef, method: IntentMethod): Promise<PaymentIntent>;
  confirmCard(ref: IntentRef, cardNumber: string): Promise<PaymentIntent>;
  authenticate(ref: IntentRef, approved: boolean): Promise<PaymentIntent>;
  settle(intentId: string): Promise<void>;
  refund(ref: RefundRef): Promise<void>;
  settleRefund(ref: RefundRef): Promise<void>;
  /** Hands the bank the firm's answer. */
  submitEvidence(disputeId: string): Promise<void>;
  /** Lets the bank keep the money. */
  closeDispute(disputeId: string): Promise<void>;
  /** The bank's decision, once its day has come. */
  decideDispute(disputeId: string, answer: string | null): Promise<void>;
}

/** Why a payment couldn't start or go on, in the words the pay page shows. */
export class PayError extends Error {
  constructor(
    readonly reason: "not_found" | "not_payable" | "amount_changed" | "in_flight" | "not_a_test_card" | "wrong_step",
    message: string,
  ) {
    super(message);
  }
}

interface PaymentRow {
  id: string;
  method: IntentMethod;
  status: IntentStatus;
  amount_cents: number;
  provider_id: string;
  settles_on: string | null;
  card_last4: string | null;
  failure_message: string | null;
}

const intentOf = (p: PaymentRow): PaymentIntent => ({
  id: p.provider_id,
  paymentId: p.id,
  method: p.method,
  status: p.status,
  amountCents: Number(p.amount_cents),
  settlesOn: p.settles_on,
  cardLast4: p.card_last4,
  failureMessage: p.failure_message,
});

async function asServer<T>(fn: (q: Queryable) => Promise<T>, env: Env): Promise<T> {
  const db = await firmDbFromEnv(env);
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  return db.asServer(fn);
}

/** The simulated processor: Stripe's behaviour for its public test cards, with no network and no money. */
export class SimulatedProvider implements PaymentProvider {
  readonly name = "simulated" as const;
  readonly testMode = true;

  constructor(
    private readonly env: Env = process.env,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async createIntent(ref: IntentRef, method: IntentMethod): Promise<PaymentIntent> {
    try {
      const row = await asServer((q) => call<PaymentRow>(q, `public.${ref.on === "retainer" ? "retainer_payment_start" : "payment_start"}($1, $2::public.payment_method, $3::uuid, $4::bigint)`, [ref.token, method, ref.key, ref.expectedCents ?? null]), this.env);
      return intentOf(row);
    } catch (error) {
      const said = (error as Error).message ?? "";
      const it = ref.on === "retainer" ? "request" : "invoice";
      if (pgCode(error) === "23503") throw new PayError("not_found", "This payment link isn't valid.");
      if (pgCode(error) === "23514") {
        if (/already processing/.test(said)) throw new PayError("in_flight", `A payment for this ${it} is already on its way.`);
        if (/amount to pay changed/.test(said)) throw new PayError("amount_changed", "The amount due has changed, so nothing was charged. Check the new amount, then pay.");
        if (/another payment/.test(said)) throw new PayError("wrong_step", "Something went wrong. Reload the page and try again.");
        throw new PayError("not_payable", `This ${it} can no longer be paid here.`);
      }
      throw error;
    }
  }

  async confirmCard(ref: IntentRef, cardNumber: string): Promise<PaymentIntent> {
    const outcome = testCardOutcome(cardNumber);
    if (outcome === "not_a_test_card") throw new PayError("not_a_test_card", "This is test mode: use one of the test cards.");
    const intent = await this.createIntent(ref, "card");
    if (intent.status !== "requires_payment_method") return intent;
    const last4 = cardLast4(cardNumber);
    if (outcome === "succeeds") {
      await this.emit("payment_intent.succeeded", intent.id, { last4 });
      // A dispute belongs to an invoice's payment: the retainer page doesn't offer the card that opens one.
      if (last4 === DISPUTED_LAST4 && ref.on !== "retainer") await this.openDispute(intent.id);
    }
    else if (outcome === "declined") await this.emit("payment_intent.payment_failed", intent.id, { last4, message: "Your card was declined." });
    else await this.emit("payment_intent.requires_action", intent.id, { last4 });
    return this.createIntent(ref, "card");
  }

  async authenticate(ref: IntentRef, approved: boolean): Promise<PaymentIntent> {
    const intent = await this.createIntent(ref, "card");
    if (intent.status !== "requires_action") return intent;
    // 4000 0000 0000 3220 is the one test card that asks; its last four are known.
    if (approved) await this.emit("payment_intent.succeeded", intent.id, { last4: "3220" });
    else await this.emit("payment_intent.payment_failed", intent.id, { last4: "3220", message: "Your bank didn't confirm the payment." });
    return this.createIntent(ref, "card");
  }

  async settle(intentId: string): Promise<void> {
    await this.emit("payment_intent.succeeded", intentId, {});
  }

  /** A card is refunded at once. A bank transfer takes days, and so does the test card whose refund is refused. */
  async refund(ref: RefundRef): Promise<void> {
    const waits = ref.method === "bank_transfer" || ref.cardLast4 === REFUND_FAILS_LAST4;
    await this.emit("refund.updated", ref.id, { status: waits ? "pending" : "succeeded" });
  }

  async settleRefund(ref: RefundRef): Promise<void> {
    if (ref.cardLast4 === REFUND_FAILS_LAST4) await this.emit("refund.failed", ref.id, { status: "failed", message: "The client's bank refused the refund." });
    else await this.emit("refund.updated", ref.id, { status: "succeeded" });
  }

  /** The test card whose payments are disputed. The payment has succeeded either way, so a failure here isn't the client's. */
  private async openDispute(intentId: string): Promise<void> {
    try {
      await this.emit("charge.dispute.created", `dp_sim_${randomBytes(12).toString("hex")}`, { payment_intent: intentId, reason: "fraudulent" });
    } catch (error) {
      console.error("[spector] The simulated processor couldn't open a dispute", error);
    }
  }

  async submitEvidence(disputeId: string): Promise<void> {
    await this.emit("charge.dispute.updated", disputeId, { status: "under_review" });
  }

  async closeDispute(disputeId: string): Promise<void> {
    await this.emit("charge.dispute.closed", disputeId, { status: "lost" });
  }

  async decideDispute(disputeId: string, answer: string | null): Promise<void> {
    await this.emit("charge.dispute.closed", disputeId, { status: disputeLoses(answer) ? "lost" : "won" });
  }

  /** Signs an event and delivers it, as a webhook would. */
  private async emit(type: ProviderEventType, objectId: string, object: Record<string, string>): Promise<void> {
    const at = this.now() / 1000;
    const body = JSON.stringify({
      id: `evt_sim_${randomBytes(12).toString("hex")}`,
      type,
      created: Math.floor(at),
      data: { object: { id: objectId, ...object } },
    });
    const answer = await receiveProviderEvent(body, signEvent(body, billingWebhookSecret(this.env), at), this.env, at);
    if (answer.status !== 200) throw new Error(`The simulated processor's event was refused (${answer.status}).`);
  }
}

/** What Spector acts on: which object each kind of event is about (by the start of its id), and the function that applies it. */
const PAYMENT = { prefix: "pi_", apply: "public.payment_apply_event($1, $2, $3, $4::jsonb)" };
const REFUND = { prefix: "re_", apply: "public.refund_apply_event($1, $2, $3, $4::jsonb)" };
const DISPUTE = { prefix: "dp_", apply: "public.dispute_apply_event($1, $2, $3, $4::jsonb)" };
const HANDLED = new Map<string, { prefix: string; apply: string }>([
  ["payment_intent.processing", PAYMENT],
  ["payment_intent.requires_action", PAYMENT],
  ["payment_intent.succeeded", PAYMENT],
  ["payment_intent.payment_failed", PAYMENT],
  ["refund.updated", REFUND],
  ["refund.failed", REFUND],
  ["charge.dispute.created", DISPUTE],
  ["charge.dispute.updated", DISPUTE],
  ["charge.dispute.closed", DISPUTE],
]);

const Event = z.object({
  id: z.string().min(1).max(200),
  type: z.string().min(1).max(100),
  data: z.object({
    object: z.object({
      id: z.string().regex(/^(pi|re|dp)_[A-Za-z0-9_]{1,100}$/),
      last4: z
        .string()
        .regex(/^\d{4}$/)
        .optional(),
      message: z.string().max(500).optional(),
      status: z.string().max(50).optional(),
      /** A dispute: the payment it is about, and what the client's bank says. */
      payment_intent: z
        .string()
        .regex(/^pi_[A-Za-z0-9_]{1,100}$/)
        .optional(),
      reason: z.string().max(100).optional(),
    }),
  }),
});

export interface EventAnswer {
  status: 200 | 400 | 404;
  outcome?: "applied" | "duplicate" | "ignored";
}

/**
 * One event from the processor: refused unless signed with the webhook secret within five minutes; then applied
 * once by its id. 200 for applied, duplicate and ignored alike, so the processor stops sending it.
 */
export async function receiveProviderEvent(body: string, signature: string | null, env: Env = process.env, nowSeconds = Date.now() / 1000): Promise<EventAnswer> {
  if (body.length > 64_000 || !verifyEventSignature(body, signature, billingWebhookSecret(env), nowSeconds)) return { status: 400 };
  let parsed: z.infer<typeof Event>;
  try {
    const read = Event.safeParse(JSON.parse(body));
    if (!read.success) return { status: 400 };
    parsed = read.data;
  } catch {
    return { status: 400 };
  }
  // A real processor sends many kinds of event. One this doesn't act on is acknowledged, so it isn't sent again.
  const handled = HANDLED.get(parsed.type);
  if (!handled) return { status: 200, outcome: "ignored" };
  const { id, last4, message, status, payment_intent, reason } = parsed.data.object;
  if (!id.startsWith(handled.prefix)) return { status: 400 };
  try {
    const outcome = await asServer(
      (q) =>
        call<EventAnswer["outcome"]>(q, handled.apply, [
          parsed.id,
          parsed.type,
          id,
          JSON.stringify({ ...(last4 ? { last4 } : {}), ...(message ? { message } : {}), ...(handled !== PAYMENT && status ? { status } : {}), ...(handled === DISPUTE ? { payment_intent, reason } : {}) }),
        ]),
      env,
    );
    return { status: 200, outcome };
  } catch (error) {
    if (pgCode(error) === "23503") return { status: 404 };
    throw error;
  }
}

/** The processor this server uses. Only the simulated one exists until Stripe's test keys arrive (OPEN-ITEMS). */
export function paymentProvider(env: Env = process.env): PaymentProvider {
  return new SimulatedProvider(env);
}
