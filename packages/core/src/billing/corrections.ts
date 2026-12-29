/*
 * Corrections (M5, Slice 4): credit notes on a finalized invoice. Whole cents, integers only. Browser-safe.
 */

/** Why a credit note was issued. The firm's own record: the client reads the note, never this. */
export const CREDIT_REASONS = ["billing_error", "courtesy", "duplicate", "other"] as const;
export type CreditReason = (typeof CREDIT_REASONS)[number];
export const CREDIT_REASON_LABELS: Record<CreditReason, string> = {
  billing_error: "Billing error",
  courtesy: "Courtesy",
  duplicate: "Duplicate",
  other: "Other",
};

/** A credit note's number, from its invoice's: "HO-2026-0412-CN-01". It keeps counting past 99. */
export function creditNoteNumber(invoiceNumber: string, sequence: number): string {
  return `${invoiceNumber}-CN-${String(sequence).padStart(2, "0")}`;
}

/**
 * What the client was charged for each line once the invoice's discount and any negative adjustment are spread over
 * the lines that charge something: what crediting that line in full gives back. The shares always add up to the
 * invoice's total, to the cent, so crediting every line credits the invoice exactly. The invoice's tax is spread over
 * its taxed lines alone.
 */
export function creditableByLine(lineAmounts: readonly number[], totalCents: number, tax?: { taxCents: number; taxed: readonly boolean[] }): number[] {
  if (tax && tax.taxCents > 0) {
    const taxes = creditableByLine(lineAmounts.map((a, i) => (tax.taxed[i] === false ? 0 : a)), tax.taxCents);
    return creditableByLine(lineAmounts, totalCents - tax.taxCents).map((cents, i) => cents + taxes[i]!);
  }
  const charged = lineAmounts.reduce((sum, a) => sum + Math.max(a, 0), 0);
  if (charged <= 0 || totalCents <= 0) return lineAmounts.map(() => 0);
  // The running total's share, rounded down, less the last one's. Two amounts multiplied can pass what a number holds.
  const upTo = (cents: number) => Number((BigInt(cents) * BigInt(totalCents)) / BigInt(charged));
  let run = 0;
  return lineAmounts.map((a) => {
    const before = upTo(run);
    run += Math.max(a, 0);
    return upTo(run) - before;
  });
}

/** A refund: asked of the processor and on its way, sent, or refused by the client's bank. */
export const REFUND_STATUSES = ["pending", "succeeded", "failed"] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];
export const REFUND_STATUS_LABELS: Record<RefundStatus, string> = { pending: "On its way", succeeded: "Refunded", failed: "Not sent" };

export interface RefundablePayment {
  id: string;
  amountCents: number;
  refundedCents: number;
  /** What the firm holds of it as the client's credit. */
  keptCents?: number;
  /** What the client's bank has taken back, or holds while it decides. */
  disputedCents?: number;
}

/** What is left of a payment to give back. */
export const refundableCents = (p: RefundablePayment) =>
  Math.max(0, p.amountCents - p.refundedCents - (p.keptCents ?? 0) - (p.disputedCents ?? 0));

/**
 * Which payments a refund comes from: `payments` newest first, each up to what is left of it. Null when there isn't
 * enough left to give back `cents`.
 */
export function allocateRefund(payments: readonly RefundablePayment[], cents: number): { paymentId: string; amountCents: number }[] | null {
  const parts: { paymentId: string; amountCents: number }[] = [];
  let left = cents;
  for (const p of payments) {
    if (left <= 0) break;
    const take = Math.min(left, refundableCents(p));
    if (take > 0) parts.push({ paymentId: p.id, amountCents: take });
    left -= take;
  }
  return left > 0 ? null : parts;
}

/** What happens to money a credit note takes past what is owed: back to the client, or kept for their next invoice. */
export const CREDIT_RETURNS = ["refund", "keep"] as const;
export type CreditReturn = (typeof CREDIT_RETURNS)[number];

export interface ReturnablePayment extends RefundablePayment {
  /** Money in operating the firm may hold as the client's credit. Trust money, or a transfer from trust, goes back. */
  keepable: boolean;
}

export interface ReturnPlan {
  refunds: { paymentId: string; amountCents: number }[];
  keeps: { paymentId: string; amountCents: number }[];
  /** Of the client's own credit used on this invoice, what they get back to use again. */
  creditBackCents: number;
}

/**
 * How `cents` already paid on an invoice goes back: `payments` newest first, and the client's credit used on it.
 * Refunding takes the payments first, and only then gives credit back. Keeping gives credit back first, then holds money
 * from every payment it may, and refunds another only for what is still left. Null when that isn't enough.
 */
export function allocateReturn(payments: readonly ReturnablePayment[], clientCreditCents: number, cents: number, how: CreditReturn): ReturnPlan | null {
  const plan: ReturnPlan = { refunds: [], keeps: [], creditBackCents: 0 };
  let left = Math.max(0, cents);
  const giveCreditBack = () => {
    plan.creditBackCents = Math.min(left, Math.max(0, clientCreditCents));
    left -= plan.creditBackCents;
  };
  if (how === "keep") giveCreditBack();
  const takeFrom = (from: readonly ReturnablePayment[], into: ReturnPlan["refunds"]) => {
    for (const p of from) {
      const take = Math.min(left, refundableCents(p));
      if (take <= 0) continue;
      into.push({ paymentId: p.id, amountCents: take });
      left -= take;
    }
  };
  if (how === "keep") takeFrom(payments.filter((p) => p.keepable), plan.keeps);
  takeFrom(how === "keep" ? payments.filter((p) => !p.keepable) : payments, plan.refunds);
  if (how === "refund") giveCreditBack();
  return left > 0 ? null : plan;
}
