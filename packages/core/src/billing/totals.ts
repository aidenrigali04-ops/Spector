import { divideRounded } from "./money";

/** One discount per invoice: a percentage in basis points (3,333 is 33.33%), or an amount in cents. */
export type Discount = { kind: "percent"; basisPoints: number } | { kind: "amount"; cents: number };

export interface InvoiceTotals {
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
}

/** The discount in cents: rounded once, never more than the subtotal, and nothing off a subtotal that isn't owed. */
export function discountCents(subtotalCents: number, discount: Discount | null): number {
  if (!discount || subtotalCents <= 0) return 0;
  const raw =
    discount.kind === "percent"
      ? divideRounded(subtotalCents * Math.min(Math.max(Math.trunc(discount.basisPoints), 0), 10_000), 10_000)
      : Math.max(Math.trunc(discount.cents), 0);
  return Math.min(raw, subtotalCents);
}

/**
 * An invoice's totals from its lines' rounded amounts: the total is always the sum of the lines shown, less the
 * rounded discount. Tax is none until tax rates arrive. `invoice_finalize` in the database does the same.
 */
export function invoiceTotals(lines: readonly { amountCents: number }[], discount: Discount | null): InvoiceTotals {
  const subtotalCents = lines.reduce((sum, l) => sum + l.amountCents, 0);
  const off = discountCents(subtotalCents, discount);
  const taxCents = 0;
  return { subtotalCents, discountCents: off, taxCents, totalCents: subtotalCents - off + taxCents };
}
