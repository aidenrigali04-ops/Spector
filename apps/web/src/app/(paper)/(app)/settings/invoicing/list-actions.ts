"use server";

import { LEDES_EXPENSE_CODES } from "@spector/core";
import type { Queryable } from "@spector/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MAX_FEE_NAME, MAX_FEE_WORDS, MAX_TYPE_NAME } from "@/lib/billing-lists";
import { hasBillingLists } from "@/server/billing/lists";
import { row, tryAsViewer, type DbError } from "@/server/sql";

/*
 * The firm's expense types and flat fees (M5, Slice 5d). The database says who may change them (owners and admins) and
 * keeps every change in the audit log.
 */

/** `field: "name"` puts the message under the name. */
export type ListResult<T = object> = ({ ok: true } & T) | { ok: false; message: string; field?: "name" };

const FAILED = "Couldn't save the change. Try again.";
const FORBIDDEN = "Only owners and admins change invoicing settings.";

function refusal(error: DbError, what: "type" | "fee"): { ok: false; message: string; field?: "name" } {
  if (error.code === "SP403") return { ok: false, message: FORBIDDEN };
  if (error.code === "23505") return { ok: false, field: "name", message: what === "type" ? "The firm has a type with this name." : "The firm has a flat fee with this name." };
  if (error.code === "23503") return { ok: false, message: what === "type" ? "This type was removed. Reload to see the list as it is." : "This flat fee was removed. Reload to see the list as it is." };
  if (error.code === "23514" && /up to 100 expense types/.test(error.message ?? "")) return { ok: false, message: "A firm has up to 100 expense types. Remove one first." };
  if (error.code === "23514" && /up to 200 flat fees/.test(error.message ?? "")) return { ok: false, message: "A firm has up to 200 flat fees. Remove one first." };
  console.error("[spector] Couldn't change a billing list", error.code, error.message);
  return { ok: false, message: FAILED };
}

/** Runs a change as the member; null when the live database doesn't have the lists yet. */
async function change<T>(what: "type" | "fee", run: (q: Queryable, firmId: string) => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; message: string; field?: "name" }> {
  const { data, error } = await tryAsViewer(async (q, v) => ((await hasBillingLists(q)) ? { value: await run(q, v.firm.id) } : null));
  if (error) return refusal(error, what);
  if (!data) return { ok: false, message: FAILED };
  revalidatePath(what === "type" ? "/settings/invoicing/expense-types" : "/settings/invoicing/flat-fees");
  if (what === "type") revalidatePath("/invoices/expenses");
  return { ok: true, value: data.value };
}

const Key = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const TypeInput = z.object({
  key: Key.nullable(),
  name: z.string().trim().min(1).max(MAX_TYPE_NAME),
  ledesCode: z.string().refine((c) => LEDES_EXPENSE_CODES.some((x) => x.code === c)),
});

/** Adds a type (no key) or changes one. A name that a removed type had brings that one back. */
export async function saveExpenseType(input: { key: string | null; name: string; ledesCode: string }): Promise<ListResult> {
  const read = TypeInput.safeParse(input);
  if (!read.success) return { ok: false, message: FAILED };
  const { key, name, ledesCode } = read.data;
  const r = await change("type", (q, firm) => q.query("select public.expense_type_save($1, $2, $3, $4)", [firm, key, name, ledesCode]));
  return r.ok ? { ok: true } : r;
}

/** Takes a type out of the choices; `kept` when expenses still have it. */
export async function removeExpenseType(key: string): Promise<ListResult<{ kept: boolean }>> {
  if (!Key.safeParse(key).success) return { ok: false, message: FAILED };
  const r = await change("type", (q, firm) => row<{ kept: boolean }>(q, "select public.expense_type_remove($1, $2) as kept", [firm, key]));
  return r.ok ? { ok: true, kept: r.value?.kept === true } : r;
}

const FeeInput = z.object({
  id: z.uuid().nullable(),
  name: z.string().trim().min(1).max(MAX_FEE_NAME),
  description: z.string().trim().max(MAX_FEE_WORDS),
  priceCents: z.number().int().min(0).max(9_999_999_999),
});

/** Adds a flat fee (no id) or changes one. With no description, the invoice says its name. */
export async function saveFlatFee(input: { id: string | null; name: string; description: string; priceCents: number }): Promise<ListResult> {
  const read = FeeInput.safeParse(input);
  if (!read.success) return { ok: false, message: FAILED };
  const { id, name, description, priceCents } = read.data;
  const r = await change("fee", (q, firm) => q.query("select public.billing_item_save($1, $2, $3, $4, $5)", [firm, id, name, description, priceCents]));
  return r.ok ? { ok: true } : r;
}

export async function removeFlatFee(id: string): Promise<ListResult> {
  if (!z.uuid().safeParse(id).success) return { ok: false, message: FAILED };
  const r = await change("fee", (q, firm) => q.query("select public.billing_item_remove($1, $2)", [firm, id]));
  return r.ok ? { ok: true } : r;
}
