import "server-only";
import type { Queryable } from "@spector/db";
import { DEFAULT_EXPENSE_TYPES, sortExpenseTypes, type FirmExpenseType, type FlatFee } from "@/lib/billing-lists";
import { row, rows } from "@/server/sql";

/*
 * The firm's expense types and flat fees (M5, Slice 5d). Anyone at the firm reads the types, since anyone can have an
 * expense to record; whoever sees billing reads the flat fees.
 */

/** Whether the live database has them yet: a deploy's code is on for a few minutes before its migration. */
export async function hasBillingLists(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regclass('public.expense_types') is not null as "on"`))?.on === true;
}

/** The firm's expense types, the removed ones too; the seven every firm starts with until the database has its list. */
export async function readExpenseTypesOn(q: Queryable, firmId: string): Promise<FirmExpenseType[]> {
  if (!(await hasBillingLists(q))) return sortExpenseTypes(DEFAULT_EXPENSE_TYPES);
  return sortExpenseTypes(
    await rows<FirmExpenseType>(q, `select t.key, t.name, t.ledes_code as "ledesCode", t.archived_at is not null as removed from public.expense_types t where t.workspace_id = $1`, [firmId]),
  );
}

export async function readFlatFeesOn(q: Queryable, firmId: string): Promise<FlatFee[]> {
  if (!(await hasBillingLists(q))) return [];
  return rows<FlatFee>(q, `select i.id::text as id, i.name, i.description, i.price_cents::float8 as "priceCents" from public.billing_items i where i.workspace_id = $1 order by lower(i.name)`, [firmId]);
}
