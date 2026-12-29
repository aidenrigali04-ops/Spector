"use server";

import { formatMoney } from "@spector/core";
import { z } from "zod";
import { matterBudgetOn } from "@/server/billing/budget";
import { viewOnlyWords } from "@/server/crm/view-only";
import { tryAsViewer } from "@/server/sql";

/*
 * Setting, changing and removing a matter's fee budget (M5, Slice 5c). The database decides who may, and keeps the
 * line in the audit log.
 */

const Cents = z.number().int().min(1).max(9_999_999_999).nullable();
const Asked = z.object({ matterId: z.uuid(), cents: Cents, was: Cents });

/** `now`: the budget someone else set since the page loaded. */
export type BudgetResult = { ok: true } | { ok: false; message: string; now?: number | null };

/** `was` is the budget the page shows, so a newer one is never undone. No `cents` removes it. */
export async function setMatterBudget(input: z.infer<typeof Asked>): Promise<BudgetResult> {
  const read = Asked.safeParse(input);
  if (!read.success) return { ok: false, message: "Enter an amount, like 20,000." };
  const { matterId, cents, was } = read.data;
  const { error } = await tryAsViewer((q) => q.query("select public.matter_budget_set($1, $2, $3)", [matterId, cents, was]));
  if (!error) return { ok: true };
  if (error.code === "SP409") {
    const { data } = await tryAsViewer((q) => matterBudgetOn(q, matterId));
    const now = data?.budgetCents ?? null;
    return { ok: false, message: now === null ? "Someone removed this budget while this was open. Save again to set it." : `Someone set this budget to ${formatMoney(now)} while this was open. Save again to change it.`, now };
  }
  if (error.code === "23503") return { ok: false, message: "This matter isn't there any more, or you can't see its billing." };
  const viewing = viewOnlyWords(error);
  if (viewing) return { ok: false, message: viewing };
  console.error("[spector] Could not set a matter's budget", error);
  return { ok: false, message: "Couldn't save the budget. Try again." };
}
