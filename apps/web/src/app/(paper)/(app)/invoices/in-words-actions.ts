"use server";

import { MAX_CENTS, parseTerms } from "@spector/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { unbilledOn } from "@/server/billing/time";
import { viewOnlyWords } from "@/server/crm/view-only";
import { row, tryAsViewer } from "@/server/sql";
import type { Done } from "./actions";

/*
 * The draft a person makes from an invoice in words (M5, Slice 6e). It comes from the page as anything typed does, so it's
 * held to what the editor is: the database decides who may bill on the matter, that the work is its own and unbilled, and
 * what it adds up to. The hours, days, rates and words of recorded work are read again here, never taken from the page.
 */

const Ids = z.array(z.uuid()).max(500);
const Input = z
  .object({
    work: Ids,
    free: Ids,
    fees: z.array(z.object({ kind: z.enum(["flat_fee", "expense"]), words: z.string().trim().min(1).max(2000), cents: z.number().int().min(1).max(MAX_CENTS) })).max(20),
    terms: z.string().refine((t) => parseTerms(t) !== null).nullable(),
    discount: z.union([z.object({ kind: z.literal("percent"), basisPoints: z.number().int().min(1).max(10_000) }), z.object({ kind: z.literal("amount"), cents: z.number().int().min(1).max(MAX_CENTS) })]).nullable(),
    memo: z.string().trim().max(2000).nullable(),
  })
  .strict();
export type InvoiceWordsDraft = z.infer<typeof Input>;

const CHANGED = "Some of this work was billed or changed meanwhile. Read it again.";
/** Undoes the draft that was started: the work isn't what the person was shown. */
class WorkChanged extends Error {
  code = "SP409";
}

/** Makes the draft with everything on it, or nothing at all. */
export async function createInvoiceFromWords(matterId: string, input: InvoiceWordsDraft): Promise<Done<{ id: string }>> {
  const matter = z.uuid().safeParse(matterId);
  const parsed = Input.safeParse(input);
  if (!matter.success || !parsed.success) return { ok: false, message: "Something here isn't valid. Read it again." };
  const { work, free, fees, terms, discount, memo } = parsed.data;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const draft = (await row<{ id: string; version: number }>(q, "select id::text as id, version from public.invoice_create_draft($1)", [matter.data]))!;
    const unbilled = work.length ? await unbilledOn(q, viewer.firm.id, matter.data) : [];
    const on = unbilled.filter((w) => work.includes(w.id));
    if (on.length !== new Set(work).size) throw new WorkChanged("the work changed");
    const own = (kind: "flat_fee" | "expense") => fees.filter((f) => f.kind === kind).map((f) => ({ kind, description: f.words, quantity: 1, rate_cents: f.cents }));
    const lines = [
      ...own("flat_fee"),
      // As the editor's "Add unbilled work" has them: time at its entry's rate and with its codes, an expense at its cost.
      ...on.map((w) => ({
        kind: w.kind,
        description: w.description,
        rate_cents: w.rateCents,
        no_charge: w.billable === "no_charge" || free.includes(w.id),
        ...(w.kind === "time" ? { entry_date: w.day, timekeeper_id: w.personId, minutes: w.minutes, time_entry_id: w.id } : { quantity: w.quantity ?? 1, expense_id: w.id }),
      })),
      ...own("expense"),
    ];
    // What wasn't said stays as the firm has it.
    const fields = {
      ...(terms === null ? {} : { terms }),
      ...(memo ? { memo } : {}),
      ...(discount === null ? {} : { discount: { kind: discount.kind, value: discount.kind === "percent" ? discount.basisPoints : discount.cents } }),
    };
    await q.query("select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [draft.id, draft.version, JSON.stringify(fields), JSON.stringify(lines)]);
    return draft.id;
  });
  if (error) {
    const looks = viewOnlyWords(error);
    if (looks) return { ok: false, message: looks };
    if (error.code === "23503") return { ok: false, message: "This matter wasn't found, or you can't bill on it." };
    // Billed between the reading and the saving.
    if (error.code === "SP409" || error.code === "23505" || /another invoice|can be billed/.test(error.message)) return { ok: false, message: CHANGED };
    if (/99,999,999\.99/.test(error.message)) return { ok: false, message: "An invoice holds up to $99,999,999.99." };
    console.error("[spector] Could not make an invoice from words", error.code, error.message);
    return { ok: false, message: "Something went wrong. Try again." };
  }
  revalidatePath("/invoices");
  return { ok: true, id: data };
}
