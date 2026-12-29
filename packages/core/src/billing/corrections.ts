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
 * invoice's total, to the cent, so crediting every line credits the invoice exactly.
 */
export function creditableByLine(lineAmounts: readonly number[], totalCents: number): number[] {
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
}

/** What is left of a payment to give back. */
export const refundableCents = (p: RefundablePayment) => Math.max(0, p.amountCents - p.refundedCents);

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
