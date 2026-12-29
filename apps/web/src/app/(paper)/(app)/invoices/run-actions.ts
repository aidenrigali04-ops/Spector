"use server";

import { RUN_MATTERS_MAX } from "@spector/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { viewOnlyWords } from "@/server/crm/view-only";
import { row, tryAsViewer } from "@/server/sql";
import type { Done } from "./actions";

/*
 * Starting a billing run (M5, Slice 5a). The database makes every draft or none, once per key. Approving, finalizing
 * and sending a run's invoices goes one invoice at a time through ./actions, as from the invoice's own page.
 */

const FAILED = "Something went wrong. Try again.";
const Run = z.object({
  key: z.uuid(),
  through: z.iso.date(),
  matters: z.array(z.uuid()).min(1).max(RUN_MATTERS_MAX),
});

/** Makes a draft for each matter with its unbilled work up to `through`, and returns the run. */
export async function createBillingRun(input: { key: string; through: string; matters: string[] }): Promise<Done<{ id: string }>> {
  const read = Run.safeParse(input);
  if (!read.success) return { ok: false, message: input.matters?.length ? FAILED : "Tick at least one matter." };
  const { key, through, matters } = read.data;
  const { data, error } = await tryAsViewer((q, v) =>
    row<{ id: string }>(q, "select public.billing_run_create($1, $2, $3::date, $4::uuid[])::text as id", [v.firm.id, key, through, matters]),
  );
  if (error) {
    const said = error.message ?? "";
    if (error.code === "23503") return { ok: false, message: "One of these matters was deleted, or you no longer have access to it. Reload to see the current list. No drafts were made." };
    if (error.code === "42501") return { ok: false, message: viewOnlyWords(error) ?? "Your role can't bill clients." };
    if (/nothing is left/.test(said)) return { ok: false, message: "Nothing is left to bill on these matters: someone else billed this work. Reload to see the current list." };
    if (/already on another invoice/.test(said)) return { ok: false, message: "Someone put some of this work on an invoice just now. Reload to see what is left. No drafts were made." };
    if (/up to today/.test(said)) return { ok: false, message: "Choose today or an earlier day." };
    console.error("[spector] Could not start a billing run", error.code, error.message);
    return { ok: false, message: FAILED };
  }
  revalidatePath("/invoices");
  return { ok: true, id: data!.id };
}
