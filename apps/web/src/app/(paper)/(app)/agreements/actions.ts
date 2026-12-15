"use server";

import { AGREEMENT_ACTIONS, MAX_BODY_BYTES, type AgreementActionName } from "@spector/core/agreements";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { clientForAgreementOn, markOutboxHandledOn, saveAgreementBodyOn, type ClientForAgreement } from "@/server/agreements/queries";
import { refusalOf, runAgreementAction, type ActionResult } from "@/server/agreements/run";
import { asViewer } from "@/server/sql";

/*
 * Agreements' server actions: each runs one action from the shared registry, as the signed-in member, exactly as
 * the chat will. Reads stay on the pages; whatever isn't a read refreshes them.
 */

export async function agreementAction(name: AgreementActionName, input: unknown): Promise<ActionResult> {
  const result = await runAgreementAction(name, input, "ui");
  if (result.ok && AGREEMENT_ACTIONS[name].effect !== "read") revalidatePath("/agreements", "layout");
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

/**
 * The editor's save of a draft's text: the whole document, naming the version it was made from. Not revalidated:
 * the editor keeps its own text, and the page reads the saved one next time it loads.
 */
export async function saveAgreementBody(
  agreementId: string,
  /** The document as JSON text: ProseMirror's attributes are objects without a prototype, which actions don't carry. */
  contentJson: string,
  base: string,
): Promise<ActionResult<{ version: string; fields: number }>> {
  if (typeof contentJson !== "string" || contentJson.length > MAX_BODY_BYTES) {
    return { ok: false, error: "invalid", message: "The agreement is too long." };
  }
  let content: unknown;
  try {
    content = JSON.parse(contentJson);
  } catch {
    return { ok: false, error: "invalid", message: "The body isn't a document." };
  }
  try {
    const data = await asViewer((q, viewer) => saveAgreementBodyOn(q, viewer, agreementId, content, base));
    return { ok: true, data };
  } catch (err) {
    unstable_rethrow(err);
    const refusal = refusalOf(err);
    if (refusal.error === "failed") console.error("[spector] Saving an agreement's text failed", err);
    return { ok: false, ...refusal };
  }
}

/**
 * Says how a message in the outbox went on: its link copied, opened in the member's mail app, or marked sent by
 * hand. Copying a signing link is on the agreement's trail.
 */
export async function markOutboxHandled(messageId: string, how: "copied" | "mailed" | "marked"): Promise<ActionResult<null>> {
  if (how !== "copied" && how !== "mailed" && how !== "marked") return { ok: false, error: "invalid", message: "Say how it went." };
  try {
    await asViewer((q, viewer) => markOutboxHandledOn(q, viewer, messageId, how));
    revalidatePath("/agreements", "layout");
    return { ok: true, data: null };
  } catch (err) {
    unstable_rethrow(err);
    const refusal = refusalOf(err);
    if (refusal.error === "failed") console.error("[spector] Marking an outbox message failed", err);
    return { ok: false, ...refusal };
  }
}
