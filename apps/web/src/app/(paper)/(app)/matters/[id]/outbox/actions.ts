"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { releaseApproversOn, releaseRefusal, releaseWriteOn, type Approver, type ReleaseInput, type ReleaseRefusal } from "@/server/releases";
import { asViewer } from "@/server/sql";

/*
 * The case outbox's server actions: one write each, as the signed-in member; the database decides the rest. Every
 * write refreshes the matter's outbox.
 */

export type ReleaseResult = { ok: true; data: unknown } | ({ ok: false } & ReleaseRefusal);

export async function releaseAction(matterId: string, input: ReleaseInput): Promise<ReleaseResult> {
  try {
    const data = await asViewer((q) => releaseWriteOn(q, input));
    revalidatePath(`/matters/${matterId}/outbox`);
    return { ok: true, data: data ?? null };
  } catch (err) {
    unstable_rethrow(err);
    const refusal = releaseRefusal(err);
    if (refusal.error === "failed") console.error(`[spector] The outbox step ${input.op} failed`, err);
    return { ok: false, ...refusal };
  }
}

/** Who could approve a package, for Ask for approval; none when it can't be read. */
export async function approversFor(releaseId: string): Promise<Approver[]> {
  try {
    return await asViewer((q) => releaseApproversOn(q, releaseId));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't read who approves a package", err);
    return [];
  }
}
