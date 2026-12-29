import "server-only";
import type { Queryable } from "@spector/db";
import type { TaxRate } from "@/lib/billing-tax";
import { row, rows } from "@/server/sql";

/* The firm's sales tax rates (M5, Slice 5d), read by whoever sees billing. */

/** Whether the live database has them yet: a deploy's code is on for a few minutes before its migration. */
export async function hasTaxRates(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regclass('public.tax_rates') is not null as "on"`))?.on === true;
}

/** The rates an invoice can be given now, by name. */
export async function readTaxRatesOn(q: Queryable, firmId: string): Promise<TaxRate[]> {
  if (!(await hasTaxRates(q))) return [];
  return rows<TaxRate>(
    q,
    `select t.id::text as id, t.name, t.place, t.rate_ppm as ppm, t.is_default as "isDefault"
     from public.tax_rates t where t.workspace_id = $1 and t.archived_at is null order by lower(t.name)`,
    [firmId],
  );
}
