"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { BILLING_SETTINGS_KEYS, changedBillingSettings, checkBillingSettings, tidyBillingSettings, type BillingSettings, type BillingSettingsErrors, type NextNumber } from "@/lib/billing-settings";
import { hasBillingSettings, readBillingSettingsOn } from "@/server/billing/settings";
import { tryAsViewer } from "@/server/sql";

/*
 * Settings, Invoicing (M5, Slice 5d). The database decides who may change them and what each may be, and keeps every
 * change in the audit log. Only the fields the person changed are written, so two admins editing different ones keep both.
 */

const Settings = z.object({
  numberPrefix: z.string().max(100),
  startingNumber: z.number(),
  defaultTerms: z.string().max(20),
  memo: z.string().max(20_000),
  footer: z.string().max(20_000),
  paymentInstructions: z.string().max(20_000),
  trustPaymentInstructions: z.string().max(20_000),
  timeIncrementMinutes: z.number(),
  approvalRequired: z.boolean(),
  remindersOn: z.boolean(),
  reminderOffsets: z.array(z.number().int().min(-60).max(180)).max(20),
  taxId: z.string().max(100),
});

export type BillingSettingsSaved = { ok: true; settings: BillingSettings; next: NextNumber } | { ok: false; message: string; errors?: BillingSettingsErrors };

const FAILED = "Couldn't save the settings. Try again.";
const FORBIDDEN = "Only owners and admins change invoicing settings.";

/** Saves the settings that differ from `seen`, the ones the page showed. */
export async function saveBillingSettings(input: { settings: BillingSettings; seen: BillingSettings }): Promise<BillingSettingsSaved> {
  const read = z.object({ settings: Settings, seen: Settings }).safeParse(input);
  if (!read.success) return { ok: false, message: FAILED };
  const now = tidyBillingSettings(read.data.settings);
  const changed = changedBillingSettings(now, tidyBillingSettings(read.data.seen));
  // Only what is being changed has to be right: a setting nobody touched doesn't stop the rest.
  const wrong = checkBillingSettings(now);
  const errors = Object.fromEntries(Object.entries(wrong).filter(([f]) => changed.includes(f as keyof BillingSettings) || (f === "reminderOffsets" && changed.includes("remindersOn")))) as BillingSettingsErrors;
  if (Object.keys(errors).length > 0) return { ok: false, message: "Check the fields marked below.", errors };

  const { data, error } = await tryAsViewer(async (q, v) => {
    if (!(await hasBillingSettings(q))) return null;
    if (changed.length > 0) {
      await q.query("select public.billing_settings_set($1, $2::jsonb)", [v.firm.id, JSON.stringify(Object.fromEntries(changed.map((f) => [BILLING_SETTINGS_KEYS[f], now[f]])))]);
    }
    return readBillingSettingsOn(q, v.firm.id);
  });
  if (error) {
    if (error.code === "SP403") return { ok: false, message: FORBIDDEN };
    if (error.code === "23514" && /already taken the first number/.test(error.message ?? "")) {
      return { ok: false, message: "Check the fields marked below.", errors: { startingNumber: "An invoice has taken the first number since this page opened, so it can't change." } };
    }
    console.error("[spector] Couldn't save the invoicing settings", error.code, error.message);
    return { ok: false, message: FAILED };
  }
  if (!data) return { ok: false, message: FORBIDDEN };
  revalidatePath("/settings/invoicing");
  revalidatePath("/invoices");
  return { ok: true, ...data };
}
