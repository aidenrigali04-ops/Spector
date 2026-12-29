import { EXPENSE_CODES, EXPENSE_TYPES, expenseTypeLabel } from "@spector/core";

/*
 * The firm's lists for billing (M5, Slice 5d): its expense types, and the flat fees it charges often. Owners and admins
 * keep them in Settings, Invoicing.
 */

export interface FirmExpenseType {
  /** What an expense holds, whatever the type is called. */
  key: string;
  name: string;
  /** Its UTBMS expense code in a LEDES file. */
  ledesCode: string;
  /** Removed while expenses had it: they keep it, and nothing new takes it. */
  removed: boolean;
}

export interface FlatFee {
  id: string;
  name: string;
  /** What the invoice says. */
  description: string;
  priceCents: number;
}

export const OTHER_EXPENSE = "other";
export const MAX_TYPE_NAME = 60;
export const MAX_FEE_NAME = 80;
export const MAX_FEE_WORDS = 2000;

/** The seven every firm starts with. */
export const DEFAULT_EXPENSE_TYPES: readonly FirmExpenseType[] = EXPENSE_TYPES.map((key) => ({ key, name: expenseTypeLabel(key), ledesCode: EXPENSE_CODES[key], removed: false }));

/** By name, with the one for everything else last. */
export function sortExpenseTypes(types: readonly FirmExpenseType[]): FirmExpenseType[] {
  return [...types].sort((a, b) => Number(a.key === OTHER_EXPENSE) - Number(b.key === OTHER_EXPENSE) || a.name.localeCompare(b.name));
}

/** What an expense's type is called; one that isn't known reads as the firm's Other. */
export function expenseTypeName(types: readonly FirmExpenseType[], key: string | null): string {
  return (types.find((t) => t.key === key) ?? types.find((t) => t.key === OTHER_EXPENSE))?.name ?? "Other";
}
