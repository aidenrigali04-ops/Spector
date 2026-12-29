import "server-only";
import type { Queryable } from "@spector/db";
import { row } from "../sql";

/*
 * A matter's fee budget (M5, Slice 5c), read as the signed-in member: `matter_budget` gives nothing to whoever can't
 * open the matter or doesn't see billing.
 */

export interface MatterBudget {
  /** Null when the matter has none. */
  budgetCents: number | null;
  /** Its fees so far: on issued invoices, on drafts, and not billed yet. */
  usedCents: number;
  /** Not for someone who can only view the matter, nor on a deleted one. */
  canSet: boolean;
}

/** Whether the live database has budgets yet: a deploy's code is on for a few minutes before its migration. */
export async function hasBudgets(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regprocedure('public.matter_budget(uuid)') is not null as "on"`))?.on === true;
}

/** For a draft: its matter's budget, and nothing added up when it has none. */
export async function draftBudgetOn(q: Queryable, matterId: string): Promise<MatterBudget | null> {
  if (!(await hasBudgets(q))) return null;
  const found = await row<MatterBudget>(
    q,
    `select b.budget_cents::float8 as "budgetCents", b.used_cents::float8 as "usedCents", b.can_set as "canSet"
     from public.matter_billing k cross join lateral public.matter_budget(k.matter_id) b where k.matter_id = $1 and k.fee_budget_cents is not null`,
    [matterId],
  );
  return found ?? null;
}

export async function matterBudgetOn(q: Queryable, matterId: string): Promise<MatterBudget | null> {
  if (!(await hasBudgets(q))) return null;
  return (await row<MatterBudget>(q, `select budget_cents::float8 as "budgetCents", used_cents::float8 as "usedCents", can_set as "canSet" from public.matter_budget($1)`, [matterId])) ?? null;
}
