"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { asViewer } from "@/server/sql";
import { theoryRefusal, theoryWriteOn, type TheoryInput, type TheoryRefusal } from "@/server/theory";

/* The Theory page's server actions: one write each, as the signed-in member; the database decides the rest. */

export type TheoryResult = { ok: true; data: unknown } | ({ ok: false } & TheoryRefusal);

export async function theoryAction(matterId: string, input: TheoryInput): Promise<TheoryResult> {
  try {
    const data = await asViewer((q) => theoryWriteOn(q, input));
    revalidatePath(`/matters/${matterId}/theory`);
    return { ok: true, data: data ?? null };
  } catch (err) {
    unstable_rethrow(err);
    const refusal = theoryRefusal(err);
    if (refusal.error === "failed") console.error(`[spector] The theory step ${input.op} failed`, err);
    return { ok: false, ...refusal };
  }
}
