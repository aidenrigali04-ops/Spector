"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { accessRefusal, accessWriteOn, type AccessInput, type AccessRefusal } from "@/server/access";
import { asViewer } from "@/server/sql";

/* Shares and access requests: one write each, as the signed-in member; the database decides who may. */

export type AccessResult = { ok: true; data: unknown } | ({ ok: false } & AccessRefusal);

export async function accessAction(input: AccessInput): Promise<AccessResult> {
  try {
    const data = await asViewer((q, viewer) => accessWriteOn(q, input, viewer.firm.timezone));
    revalidatePath("/settings/access");
    if ("matter_id" in input && typeof input.matter_id === "string") revalidatePath(`/matters/${input.matter_id}`, "layout");
    else revalidatePath("/matters", "layout");
    return { ok: true, data: data ?? null };
  } catch (err) {
    unstable_rethrow(err);
    const refusal = accessRefusal(err);
    if (refusal.error === "failed") console.error(`[spector] The access step ${input.op} failed`, err);
    return { ok: false, ...refusal };
  }
}
