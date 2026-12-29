"use server";

import { AGREEMENT_ACTIONS, CLAUSE_CATEGORIES, MAX_BODY_BYTES, type AgreementActionName, type ClauseCategory } from "@spector/core/agreements";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { aiFeatureOn } from "@/lib/ai-features";
import {
  approvalStateOn,
  clientForAgreementOn,
  listAgreementTemplatesOn,
  markOutboxHandledOn,
  saveAgreementBodyOn,
  type AgreementTemplate,
  type ApprovalState,
  type ClientForAgreement,
} from "@/server/agreements/queries";
import { createClauseOn, duplicateClauseOn, listClausesOn, saveTemplateBodyOn, updateClauseOn, type Clause } from "@/server/agreements/library";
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

/** The firm's templates, for New agreement started from a client's or a matter's record, and whether one can be described in words instead; none when they can't be read. */
export async function templatesForNewAgreement(): Promise<{ templates: AgreementTemplate[]; describes: boolean } | null> {
  try {
    return { templates: await asViewer((q, viewer) => listAgreementTemplatesOn(q, viewer)), describes: aiFeatureOn(process.env, "agreements-draft") };
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't read the templates for a new agreement", err);
    return null;
  }
}

/**
 * Where a draft's approval stands now: the page asks after its text is saved (which doesn't refresh it), so it
 * never says "ready to send" about a version nobody approved. Null when it can't be read.
 */
export async function approvalStateFor(agreementId: string): Promise<ApprovalState | null> {
  try {
    return await asViewer((q, viewer) => approvalStateOn(q, viewer, agreementId));
  } catch (err) {
    unstable_rethrow(err);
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

/** The template editor's save of a firm template's text, as the agreement editor saves a draft's. */
export async function saveTemplateBody(templateId: string, contentJson: string, base: string): Promise<ActionResult<{ version: string; fields: number }>> {
  const content = parseDoc(contentJson);
  if (!content.ok) return content;
  try {
    const data = await asViewer((q, viewer) => saveTemplateBodyOn(q, viewer, templateId, content.value, base));
    return { ok: true, data };
  } catch (err) {
    unstable_rethrow(err);
    const refusal = refusalOf(err);
    if (refusal.error === "failed") console.error("[spector] Saving a template's text failed", err);
    return { ok: false, ...refusal };
  }
}

/** The clause library for the editor's picker: the firm's and Spector's, searched. */
export async function findClauses(query: { q?: string; category?: ClauseCategory }): Promise<Clause[]> {
  try {
    return await asViewer((q, viewer) => listClausesOn(q, viewer, { q: query.q?.slice(0, 200), category: query.category, limit: 50 }));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't read the clause library", err);
    return [];
  }
}

/**
 * A clause saved from the editor (a selection, or the clause dialog's text), new or changed: the editor's document
 * rather than markup, so italics and numbered lists survive.
 */
export async function saveClause(input: {
  clause_id?: string;
  title: string;
  category: ClauseCategory;
  contentJson: string;
}): Promise<ActionResult<{ clause_id: string }>> {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title || title.length > 120) return { ok: false, error: "invalid", message: "Give the clause a title (up to 120 characters)." };
  if (!(CLAUSE_CATEGORIES as readonly string[]).includes(input.category)) return { ok: false, error: "invalid", message: "Pick a category." };
  const content = parseDoc(input.contentJson);
  if (!content.ok) return content;
  try {
    const clause_id = await asViewer(async (q, viewer) => {
      if (input.clause_id) {
        await updateClauseOn(q, viewer, { clause_id: input.clause_id, title, category: input.category, content: content.value });
        return input.clause_id;
      }
      return createClauseOn(q, viewer, { title, category: input.category, content: content.value });
    });
    revalidatePath("/agreements", "layout");
    return { ok: true, data: { clause_id } };
  } catch (err) {
    unstable_rethrow(err);
    const refusal = refusalOf(err);
    if (refusal.error === "failed") console.error("[spector] Saving a clause failed", err);
    return { ok: false, ...refusal };
  }
}

/** A firm copy of a clause (a starter, say), to edit as the firm's own. */
export async function duplicateClause(clauseId: string): Promise<ActionResult<{ clause_id: string }>> {
  try {
    const clause_id = await asViewer((q, viewer) => duplicateClauseOn(q, viewer, clauseId));
    revalidatePath("/agreements", "layout");
    return { ok: true, data: { clause_id } };
  } catch (err) {
    unstable_rethrow(err);
    const refusal = refusalOf(err);
    if (refusal.error === "failed") console.error("[spector] Copying a clause failed", err);
    return { ok: false, ...refusal };
  }
}

function parseDoc(json: string): { ok: true; value: unknown } | { ok: false; error: "invalid"; message: string } {
  if (typeof json !== "string" || json.length > MAX_BODY_BYTES) return { ok: false, error: "invalid", message: "The text is too long." };
  try {
    return { ok: true, value: JSON.parse(json) };
  } catch {
    return { ok: false, error: "invalid", message: "The text isn't a document." };
  }
}
