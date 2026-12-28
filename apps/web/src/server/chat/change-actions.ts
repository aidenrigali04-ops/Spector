"use server";

import { randomUUID } from "node:crypto";
import { ChangeProposal } from "@spector/core";
import { DOC_SCHEMA, newSuggestionId, suggestReplace } from "@spector/core/docs";
import { saveProperty } from "@/app/(paper)/(app)/clients/property-actions";
import { runAgreementAction } from "@/server/agreements/run";
import { getDocumentOn } from "@/server/docs/queries";
import { saveDraft } from "@/server/messages/actions";
import { saveDocumentText } from "@/server/docs/save";
import { asViewer, rows } from "@/server/sql";
import { getViewer } from "@/server/viewer";

/*
 * What a change card's Confirm does for a document and an agreement (chat actions, slice 2). Each runs as the
 * signed-in member through the section's own code, so its permissions and checks apply: a document edit is saved
 * into the document as a suggestion (nothing is changed outright), and an agreement change is one of the
 * agreement's own actions on a draft. An event's move goes through the calendar's action from the card itself.
 */

export type ChangeResult = { ok: true; href: string } | { ok: false; message: string };

const DOC_GONE = "That document can't be found.";
const DOC_FAILED = "Couldn't add the suggestion. Try again.";

/** Writes the edit into the document as a suggestion by the member, for whoever edits it to accept or reject. */
export async function confirmDocumentEdit(raw: unknown): Promise<ChangeResult> {
  const parsed = ChangeProposal.safeParse(raw);
  if (!parsed.success || parsed.data.kind !== "edit_document") return { ok: false, message: DOC_FAILED };
  const p = parsed.data;
  const viewer = await getViewer();
  const doc = await asViewer((q, v) => getDocumentOn(q, v, p.documentId));
  if (!doc || doc.removed) return { ok: false, message: DOC_GONE };
  if (doc.role !== "editor") return { ok: false, message: "You can read this document but not edit it." };
  const content = suggestReplace(doc.content, p.find, p.replace, { id: newSuggestionId(), by: viewer.id, name: viewer.name });
  if (!content) return { ok: false, message: "Those words aren't in the document as they were. Open it to make the change." };
  const saved = await saveDocumentText(doc.id, { schema: DOC_SCHEMA, revision: doc.revision, attempt: randomUUID(), content }, { userId: viewer.id });
  if ("revision" in saved) return { ok: true, href: `/docs/${doc.id}` };
  if ("locked" in saved) return { ok: false, message: `${saved.locked.holder_name ?? "Someone"} is editing this document. Try again when they're done.` };
  if ("stale" in saved) return { ok: false, message: "The document just changed. Try again." };
  if ("removed" in saved) return { ok: false, message: DOC_GONE };
  if ("error" in saved && saved.error === "read_only") return { ok: false, message: "This document can't be edited right now." };
  if ("error" in saved && saved.error === "missing") return { ok: false, message: DOC_GONE };
  return { ok: false, message: DOC_FAILED };
}

/** Makes the change to the draft agreement, as the member. */
export async function confirmAgreementChange(raw: unknown): Promise<ChangeResult> {
  const parsed = ChangeProposal.safeParse(raw);
  if (!parsed.success || parsed.data.kind !== "change_agreement") return { ok: false, message: "Couldn't change the agreement. Try again." };
  const { agreementId, change } = parsed.data;
  const result =
    change.action === "rename"
      ? await runAgreementAction("rename_agreement", { agreement_id: agreementId, title: change.title }, "chat")
      : change.action === "set_variable"
        ? await runAgreementAction("set_agreement_variables", { agreement_id: agreementId, values: { [change.key]: change.value } }, "chat")
        : await runAgreementAction("add_agreement_text", { agreement_id: agreementId, markup: change.markup, ...(change.after ? { after: change.after } : {}) }, "chat");
  return result.ok ? { ok: true, href: `/agreements/${agreementId}` } : { ok: false, message: result.message };
}

/**
 * Sets the field of the client or the matter, as the member, through the record's own save: it goes through only
 * while the field still holds what the card showed. `back` puts back what it held, on the same terms.
 */
export async function confirmFieldChange(raw: unknown, back = false): Promise<ChangeResult> {
  const parsed = ChangeProposal.safeParse(raw);
  if (!parsed.success || parsed.data.kind !== "set_field") return { ok: false, message: "Couldn't change the record. Try again." };
  const p = parsed.data;
  const saved = await saveProperty({ object: p.object, id: p.recordId, property: p.property, expected: back ? p.value : p.was, value: back ? p.was : p.value });
  if (saved.ok) return { ok: true, href: `/${p.object === "client" ? "clients" : "matters"}/${p.recordId}` };
  if (saved.reason === "changed") return { ok: false, message: `${p.label} was changed${saved.by ? ` by ${saved.by}` : ""} since Spector read it. Open the record to see it.` };
  return { ok: false, message: saved.message };
}

/** The member's own unsent draft in a channel (not in a thread), or null. Their own row, by row-level security. */
const draftIn = (channelId: string): Promise<string | null> =>
  asViewer(async (q) => {
    const [d] = await rows<{ text: string }>(q, "select text from public.message_drafts where channel_id = $1 and user_id = (select auth.uid()) and thread_parent_id is null", [channelId]);
    return d?.text ?? null;
  });

/**
 * Saves the message as the member's unsent draft in the channel, through the messages' own save; nothing is posted.
 * A draft the member already has there is never replaced. `back` removes the draft, while it is still as it was saved.
 */
export async function confirmMessageDraft(raw: unknown, back = false): Promise<ChangeResult> {
  const parsed = ChangeProposal.safeParse(raw);
  if (!parsed.success || parsed.data.kind !== "draft_message") return { ok: false, message: "Couldn't save the draft. Try again." };
  const p = parsed.data;
  const href = `/messages/${p.channelId}`;
  const now = await draftIn(p.channelId);
  if (back) {
    if (now === null) return { ok: true, href };
    if (now !== p.text) return { ok: false, message: "The draft was edited since. Open the channel to change or remove it." };
    await saveDraft(p.channelId, { text: "", mentions: [] });
    return (await draftIn(p.channelId)) === null ? { ok: true, href } : { ok: false, message: "Couldn't remove the draft. Open the channel to remove it." };
  }
  if (now !== null && now !== p.text) return { ok: false, message: "You already have an unsent draft in that channel. Send or clear it first." };
  await saveDraft(p.channelId, { text: p.text, mentions: [] });
  // The save says nothing when it is refused: the draft is read back.
  return (await draftIn(p.channelId)) === p.text ? { ok: true, href } : { ok: false, message: "Couldn't save the draft. That channel may not be open to you." };
}
