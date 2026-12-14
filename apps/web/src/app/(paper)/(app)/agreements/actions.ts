"use server";

import type { AgreementActionName } from "@spector/core/agreements";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { clientForAgreementOn, type ClientForAgreement } from "@/server/agreements/queries";
import { runAgreementAction, type ActionResult } from "@/server/agreements/run";
import { asViewer } from "@/server/sql";

/*
 * Agreements' server actions: each runs one action from the shared registry, as the signed-in member, exactly as
 * the chat will. Reads stay on the pages; these write.
 */

const WRITES = new Set<AgreementActionName>([
  "create_agreement",
  "rename_agreement",
  "set_agreement_variables",
  "add_agreement_recipient",
  "remove_agreement_recipient",
  "delete_agreement",
]);

export async function agreementAction(name: AgreementActionName, input: unknown): Promise<ActionResult> {
  const result = await runAgreementAction(name, input, "ui");
  if (result.ok && WRITES.has(name)) revalidatePath("/agreements", "layout");
  return result;
}

/** A client's matters and the people who can sign for it, for New agreement; null when the reader can't see it. */
export async function clientForAgreement(clientId: string): Promise<ClientForAgreement | null> {
  try {
    return await asViewer((q, viewer) => clientForAgreementOn(q, viewer, clientId));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't read a client for a new agreement", err);
    return null;
  }
}
