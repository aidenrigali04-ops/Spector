import { invoiceNumber, isNumberPrefix, parseTaxId } from "@spector/core";

/*
 * The firm's invoicing settings (M5, Slice 5d), as Settings, Invoicing shows and saves them. The page and the action
 * check them with the same words; the database checks them again.
 */

export interface BillingSettings {
  numberPrefix: string;
  startingNumber: number;
  /** "on_receipt" or "net_30": what a new draft starts with. */
  defaultTerms: string;
  memo: string;
  footer: string;
  /** How to pay an invoice by check or wire. */
  paymentInstructions: string;
  /** How to pay into the firm's trust account: shown where a client pays a retainer, never on an invoice. */
  trustPaymentInstructions: string;
  timeIncrementMinutes: number;
  approvalRequired: boolean;
  remindersOn: boolean;
  /** Days from the due date; negative is before it. */
  reminderOffsets: number[];
  taxId: string;
}
export type BillingSettingsField = keyof BillingSettings;
export type BillingSettingsErrors = Partial<Record<BillingSettingsField, string>>;

/** The number the next invoice takes. `taken`: an invoice has had one, so the first number is settled. */
export interface NextNumber {
  year: number;
  sequence: number;
  taken: boolean;
}

/** Each field's name in the database, in the page's order. */
export const BILLING_SETTINGS_KEYS: Record<BillingSettingsField, string> = {
  numberPrefix: "number_prefix",
  startingNumber: "starting_number",
  defaultTerms: "default_terms",
  memo: "memo",
  footer: "footer",
  paymentInstructions: "payment_instructions",
  trustPaymentInstructions: "trust_payment_instructions",
  timeIncrementMinutes: "time_increment_minutes",
  approvalRequired: "approval_required",
  remindersOn: "reminders_on",
  reminderOffsets: "reminder_offsets",
  taxId: "tax_id",
};
export const BILLING_SETTINGS_FIELDS = Object.keys(BILLING_SETTINGS_KEYS) as BillingSettingsField[];

export const DEFAULT_TERMS = ["on_receipt", "net_15", "net_30", "net_45", "net_60"] as const;
/** What time may be rounded up to: each exact in hundredths of an hour, as a bill and a LEDES file say it. */
export const TIME_INCREMENTS: readonly { minutes: number; label: string; hint: string }[] = [
  { minutes: 6, label: "6 minutes", hint: "A tenth of an hour. 10 minutes bills as 0.2 hours." },
  { minutes: 15, label: "15 minutes", hint: "A quarter of an hour. 10 minutes bills as 0.25 hours." },
  { minutes: 30, label: "30 minutes", hint: "Half an hour. 10 minutes bills as 0.5 hours." },
];
export const MAX_WORDS = 2000;
const MAX_FIRST_NUMBER = 9_999_999;

/** What is wrong with each setting, in words that say what to do. Empty when they can be saved. */
export function checkBillingSettings(s: BillingSettings): BillingSettingsErrors {
  const errors: BillingSettingsErrors = {};
  if (!isNumberPrefix(s.numberPrefix)) errors.numberPrefix = "Use one to six letters or digits, like HO.";
  if (!Number.isInteger(s.startingNumber) || s.startingNumber < 1 || s.startingNumber > MAX_FIRST_NUMBER) errors.startingNumber = "Enter a whole number from 1 to 9,999,999.";
  if (!(DEFAULT_TERMS as readonly string[]).includes(s.defaultTerms)) errors.defaultTerms = "Choose one of the terms listed.";
  for (const field of ["memo", "footer", "paymentInstructions", "trustPaymentInstructions"] as const) {
    if (s[field].length > MAX_WORDS) errors[field] = "Keep it to 2,000 characters.";
  }
  if (!TIME_INCREMENTS.some((t) => t.minutes === s.timeIncrementMinutes)) errors.timeIncrementMinutes = "Choose 6, 15 or 30 minutes.";
  if (s.remindersOn && s.reminderOffsets.length === 0) errors.reminderOffsets = "Choose at least one day, or turn reminders off.";
  if (s.reminderOffsets.length > 8) errors.reminderOffsets = "Choose up to eight days.";
  if (s.taxId && !parseTaxId(s.taxId)) errors.taxId = "Enter the nine digits of the firm's tax ID, like 12-3456789.";
  return errors;
}

/** The settings as they are saved: tidied, so what the page showed and what was typed compare as the same. */
export function tidyBillingSettings(s: BillingSettings): BillingSettings {
  return {
    ...s,
    numberPrefix: s.numberPrefix.trim().toUpperCase(),
    memo: s.memo.trim(),
    footer: s.footer.trim(),
    paymentInstructions: s.paymentInstructions.trim(),
    trustPaymentInstructions: s.trustPaymentInstructions.trim(),
    reminderOffsets: [...new Set(s.reminderOffsets)].sort((a, b) => a - b),
    taxId: s.taxId.trim() ? (parseTaxId(s.taxId) ?? s.taxId.trim()) : "",
  };
}

/** The fields `now` changed from what the page showed. */
export function changedBillingSettings(now: BillingSettings, seen: BillingSettings): BillingSettingsField[] {
  return BILLING_SETTINGS_FIELDS.filter((f) => JSON.stringify(now[f]) !== JSON.stringify(seen[f]));
}

/** "HO-2026-0073": the next invoice's number with these settings. */
export function nextInvoiceNumber(s: Pick<BillingSettings, "numberPrefix" | "startingNumber">, next: NextNumber): string {
  return invoiceNumber(s.numberPrefix.trim().toUpperCase(), next.year, next.taken ? next.sequence : s.startingNumber);
}
