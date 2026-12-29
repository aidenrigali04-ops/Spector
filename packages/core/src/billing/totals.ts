import { divideRounded } from "./money";

/** One discount per invoice: a percentage in basis points (3,333 is 33.33%), or an amount in cents. */
export type Discount = { kind: "percent"; basisPoints: number } | { kind: "amount"; cents: number };

export interface InvoiceTotals {
  subtotalCents: number;
  discountCents: number;
  /** What the tax is on. */
  taxableCents: number;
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
 * rounded discount, and the tax. Tax is on the lines that aren't marked untaxed, less their share of the discount,
 * rounded once; its rate is in millionths. `private.invoice_sums` in the database does the same.
 */
export function invoiceTotals(lines: readonly { amountCents: number; taxed?: boolean }[], discount: Discount | null, taxPpm: number | null = null): InvoiceTotals {
  const subtotalCents = lines.reduce((sum, l) => sum + l.amountCents, 0);
  const off = discountCents(subtotalCents, discount);
  const marked = lines.reduce((sum, l) => sum + (l.taxed === false ? 0 : l.amountCents), 0);
  const taxableCents = !taxPpm || subtotalCents <= 0 || marked <= 0 ? 0 : Math.max(marked - share(off, marked, subtotalCents), 0);
  const taxCents = share(taxableCents, taxPpm ?? 0, 1_000_000);
  return { subtotalCents, discountCents: off, taxableCents, taxCents, totalCents: subtotalCents - off + taxCents };
}

/** `cents` times `by`, over `of`, none of them less than nothing, rounded half up. Two amounts multiplied can pass what a number holds. */
const share = (cents: number, by: number, of: number) => Number((BigInt(cents) * BigInt(by) * BigInt(2) + BigInt(of)) / (BigInt(of) * BigInt(2)));
