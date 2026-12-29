import "server-only";
import type { Queryable } from "@spector/db";
import { BILLING_SETTINGS_KEYS, type BillingSettings, type NextNumber } from "@/lib/billing-settings";
import { row } from "@/server/sql";

/*
 * The firm's invoicing settings (M5, Slice 5d). Whoever sees billing reads them, by the table's own rule; owners and
 * admins change them, through billing_settings_set.
 */

/** Whether the live database can change them yet: a deploy's code is on for a few minutes before its migration. */
export async function hasBillingSettings(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regprocedure('public.billing_settings_set(uuid, jsonb)') is not null as "on"`))?.on === true;
}

export interface BillingSettingsRead {
  settings: BillingSettings;
  next: NextNumber;
}

/** The settings and the next invoice's number, or null for someone who doesn't see billing. */
export async function readBillingSettingsOn(q: Queryable, firmId: string): Promise<BillingSettingsRead | null> {
  const found = await row<{ s: Record<string, unknown>; next: NextNumber }>(
    q,
    `select to_jsonb(s) as s, public.billing_next_number(s.workspace_id) as next from public.billing_settings s where s.workspace_id = $1`,
    [firmId],
  );
  if (!found?.next) return null;
  const text = (key: keyof typeof BILLING_SETTINGS_KEYS) => (found.s[BILLING_SETTINGS_KEYS[key]] as string | null) ?? "";
  return {
    settings: {
      numberPrefix: text("numberPrefix"),
      startingNumber: Number(found.s.starting_number),
      defaultTerms: text("defaultTerms"),
      memo: text("memo"),
      footer: text("footer"),
      paymentInstructions: text("paymentInstructions"),
      trustPaymentInstructions: text("trustPaymentInstructions"),
      timeIncrementMinutes: Number(found.s.time_increment_minutes),
      approvalRequired: found.s.approval_required === true,
      remindersOn: found.s.reminders_on === true,
      reminderOffsets: ((found.s.reminder_offsets as number[] | null) ?? []).map(Number),
      taxId: text("taxId"),
    },
    next: { year: Number(found.next.year), sequence: Number(found.next.sequence), taken: found.next.taken === true },
  };
}
