import { formatTaxRate } from "@spector/core";

/*
 * Sales tax (M5, Slice 5d). The firm keeps its rates in Settings, Invoicing; an invoice has one or none, with its own copy
 * of the name and the percentage.
 */

export interface TaxRate {
  id: string;
  /** What the client reads. */
  name: string;
  /** Where it applies, for the firm. */
  place: string | null;
  /** In millionths: 76,250 is 7.625%. */
  ppm: number;
  /** New drafts start with it. */
  isDefault: boolean;
}

/** An invoice's own copy. */
export interface InvoiceTax {
  rateId: string;
  name: string;
  ppm: number;
}

export const MAX_TAX_NAME = 60;
export const MAX_TAX_PLACE = 200;

/** What to tell someone whose draft has a rate the firm has since changed or removed; null when it is as it was. */
export function taxNotice(tax: InvoiceTax | null, rates: readonly TaxRate[]): { message: string; now: TaxRate | null } | null {
  if (!tax) return null;
  const now = rates.find((r) => r.id === tax.rateId) ?? null;
  if (!now) return { message: `${tax.name} was removed from the firm's rates. This draft still has it.`, now: null };
  if (now.ppm === tax.ppm) return null;
  return { message: `${now.name} is ${formatTaxRate(now.ppm)} now. This draft has ${formatTaxRate(tax.ppm)}.`, now };
}
