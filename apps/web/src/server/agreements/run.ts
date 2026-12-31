import "server-only";
import {
  AGREEMENT_ACTIONS,
  DEFAULT_AGREEMENTS_QUERY,
  isAgreementAction,
  parseAgreementAction,
  type AgreementActionInput,
  type AgreementActionName,
} from "@spector/core/agreements";
import type { Queryable } from "@spector/db";
import { unstable_rethrow } from "next/navigation";
import { asViewer, pgCode } from "../sql";
import {
  createClauseOn,
  createTemplateOn,
  deleteClauseOn,
  deleteTemplateOn,
  duplicateTemplateOn,
  getTemplateForChatOn,
  insertClauseOn,
  LibraryForbidden,
  listClausesForChatOn,
  saveAgreementAsTemplateOn,
  updateClauseOn,
  updateTemplateOn,
} from "./library";
import { createForClientsOn } from "./bulk";
import { agreementReportOn } from "./report";
import {
  addAgreementFieldOn,
  addAgreementTextOn,
  addRecipientOn,
  AgreementInvalid,
  AgreementNotFound,
  AgreementStale,
  changeRecipientOn,
  createAgreementOn,
  deleteAgreementOn,
  duplicateAgreementOn,
  getAgreementOn,
  listAgreementsOn,
  listAgreementTemplatesOn,
  listOutboxOn,
  moveRecipientOn,
  moveSectionOn,
  mySigningLinkOn,
  remindAgreementOn,
  removeRecipientOn,
  removeSectionOn,
  replaceAgreementTextOn,
  renameAgreementOn,
  revertAgreementOn,
  sendAgreementOn,
  setAccessCodeOn,
  listApproversOn,
  requestApprovalOn,
  decideApprovalOn,
  withdrawApprovalOn,
  setAgreementVariablesOn,
  setSigningOrderOn,
  startInPersonOn,
  sweepAgreementsOn,
  voidAgreementOn,
  writeAgreementBodyOn,
  type AgreementReader,
} from "./queries";

/*
 * The one way anything acts on an agreement: the UI's server actions and, when the chat gets tools, the chat. An
 * action is checked against its schema, then run as the signed-in member in one transaction, so walls, roles and
 * the database's rules apply the same whoever asks. A refusal comes back as a value the caller words.
 */

export type ActionRefusal =
  | { error: "invalid"; message: string }
  | { error: "not_found"; message: string }
  | { error: "not_draft"; message: string }
  | { error: "not_ready"; message: string }
  | { error: "conflict"; message: string }
  | { error: "stale"; message: string }
  | { error: "duplicate"; message: string }
  | { error: "forbidden"; message: string }
  | { error: "approval_required"; message: string }
  | { error: "failed"; message: string };

export type ActionResult<T = unknown> = { ok: true; data: T } | ({ ok: false } & ActionRefusal);

/** What each action does, given its checked input. */
const HANDLERS: { [N in AgreementActionName]: (q: Queryable, r: AgreementReader, input: AgreementActionInput<N>) => Promise<unknown> } = {
  list_agreements: (q, r, i) =>
    listAgreementsOn(
      q,
      r,
      { ...DEFAULT_AGREEMENTS_QUERY, status: i.status, owner: i.owner, q: i.q, client: i.client_id ?? null, matter: i.matter_id ?? null },
      i.limit,
    ),
  agreement_report: (q, r, i) => agreementReportOn(q, r, i.period),
  get_agreement: async (q, r, i) => {
    const a = await getAgreementOn(q, r, i.agreement_id);
    if (!a) throw new AgreementNotFound();
    return a;
  },
  list_agreement_templates: (q, r) => listAgreementTemplatesOn(q, r),
  get_agreement_template: (q, r, i) => getTemplateForChatOn(q, r, i.template_id),
  create_agreement_template: async (q, r, i) => ({ template_id: await createTemplateOn(q, r, i) }),
  save_agreement_as_template: async (q, r, i) => ({ template_id: await saveAgreementAsTemplateOn(q, r, i) }),
  update_agreement_template: (q, r, i) => updateTemplateOn(q, r, i),
  duplicate_agreement_template: async (q, r, i) => ({ template_id: await duplicateTemplateOn(q, r, i.template_id, i.name) }),
  delete_agreement_template: (q, r, i) => deleteTemplateOn(q, r, i.template_id),
  list_agreement_clauses: (q, r, i) => listClausesForChatOn(q, r, i),
  add_agreement_clause: (q, r, i) => insertClauseOn(q, r, i.agreement_id, i.clause_id, i.after),
  create_agreement_clause: async (q, r, i) => ({ clause_id: await createClauseOn(q, r, i) }),
  update_agreement_clause: (q, r, i) => updateClauseOn(q, r, i),
  delete_agreement_clause: (q, r, i) => deleteClauseOn(q, r, i.clause_id),
  create_agreement: async (q, r, i) => ({ agreement_id: await createAgreementOn(q, r, i) }),
  create_agreements_for_clients: (q, r, i) => createForClientsOn(q, r, i),
  rename_agreement: (q, r, i) => renameAgreementOn(q, r, i.agreement_id, i.title),
  set_agreement_variables: async (q, r, i) => ({ variables: await setAgreementVariablesOn(q, r, i.agreement_id, i.values, i.expected) }),
  add_agreement_recipient: (q, r, i) => addRecipientOn(q, r, i.agreement_id, i),
  write_agreement_body: (q, r, i) => writeAgreementBodyOn(q, r, i.agreement_id, i.markup),
  add_agreement_text: (q, r, i) => addAgreementTextOn(q, r, i.agreement_id, i.markup, i.after),
  replace_agreement_text: (q, r, i) => replaceAgreementTextOn(q, r, i.agreement_id, i.find, i.replace),
  move_agreement_section: (q, r, i) => moveSectionOn(q, r, i.agreement_id, i),
  remove_agreement_section: (q, r, i) => removeSectionOn(q, r, i.agreement_id, i.section),
  add_agreement_field: (q, r, i) => addAgreementFieldOn(q, r, i.agreement_id, i),
  set_agreement_signing_order: (q, r, i) => setSigningOrderOn(q, r, i.agreement_id, i.on),
  move_agreement_recipient: (q, r, i) => moveRecipientOn(q, r, i.agreement_id, i.recipient_id, i.position),
  remove_agreement_recipient: (q, r, i) => removeRecipientOn(q, r, i.agreement_id, i.recipient_id),
  send_agreement: (q, r, i) => sendAgreementOn(q, r, i),
  get_my_signing_link: (q, r, i) => mySigningLinkOn(q, r, i.agreement_id),
  list_agreement_outbox: (q, r, i) => listOutboxOn(q, r, i),
  remind_agreement: (q, r, i) => remindAgreementOn(q, r, i.agreement_id),
  void_agreement: (q, r, i) => voidAgreementOn(q, r, i.agreement_id, i.reason),
  revert_agreement: (q, r, i) => revertAgreementOn(q, r, i.agreement_id),
  change_agreement_recipient: (q, r, i) => changeRecipientOn(q, r, i),
  start_in_person_signing: (q, r, i) => startInPersonOn(q, r, i),
  set_agreement_access_code: (q, r, i) => setAccessCodeOn(q, r, i),
  list_agreement_approvers: async (q, r, i) => ({ approvers: await listApproversOn(q, r, i.agreement_id) }),
  request_agreement_approval: (q, r, i) => requestApprovalOn(q, r, i),
  decide_agreement_approval: (q, r, i) => decideApprovalOn(q, r, i),
  withdraw_agreement_approval: (q, r, i) => withdrawApprovalOn(q, r, i.agreement_id),
  duplicate_agreement: async (q, r, i) => ({ agreement_id: await duplicateAgreementOn(q, r, i.agreement_id, i.title) }),
  get_signed_copy: async (q, r, i) => {
    const a = await getAgreementOn(q, r, i.agreement_id);
    if (!a) throw new AgreementNotFound();
    if (a.status === "draft") throw Object.assign(new Error("It hasn't been sent: there's no signed copy yet."), { hint: "agreement_not_open" });
    return {
      path: signedCopyPath(a.id),
      status: a.status,
      final: a.status === "completed",
      completed_at: a.completed_at,
      sha256: a.content_hash,
    };
  },
  delete_agreement: (q, r, i) => deleteAgreementOn(q, r, i.agreement_id),
};

/** Where an agreement's signed copy and certificate print from. */
const signedCopyPath = (agreementId: string) => `/agreements/${agreementId}/certificate`;

/** Refusals the database words for people: the state an agreement is in stops it ("Only an agreement out for…"). */
const CONFLICTS = new Set([
  "agreement_not_open",
  "agreement_nobody_waiting",
  "agreement_completed",
  "agreement_not_signer",
  "signing_not_turn",
  "signing_done",
  "recipient_done",
  "in_person_not_turn",
  "in_person_cc",
  "in_person_member",
  "access_code_cc",
  "access_code_member",
  "agreement_not_approved",
  "approval_pending",
  "approval_current",
  "approval_not_pending",
  "approval_not_yours",
  "approval_changed",
]);

/** A database refusal, as the caller words it. */
export function refusalOf(err: unknown): ActionRefusal {
  if (err instanceof AgreementNotFound) return { error: "not_found", message: err.message };
  if (err instanceof AgreementStale) return { error: "stale", message: err.message };
  if (err instanceof AgreementInvalid) return { error: "invalid", message: err.message };
  if (err instanceof LibraryForbidden) return { error: "forbidden", message: err.message };
  const code = pgCode(err);
  const hint = (err as { hint?: unknown } | null)?.hint;
  if (hint === "agreement_not_draft") return { error: "not_draft", message: "A sent agreement can't be changed. Revert it to a draft first." };
  // What isn't ready, as the database says it: "Add someone who signs.", "Fee.Retainer is empty."…
  if (hint === "agreement_not_ready") return { error: "not_ready", message: (err as Error).message };
  if (hint === "agreement_not_found") return { error: "not_found", message: "That agreement isn't there, or is behind a wall." };
  if (typeof hint === "string" && CONFLICTS.has(hint)) return { error: "conflict", message: (err as Error).message };
  if (hint === "agreement_reason") return { error: "invalid", message: (err as Error).message };
  if (
    hint === "recipient_invalid" ||
    hint === "recipient_unchanged" ||
    hint === "access_code_invalid" ||
    hint === "approval_self" ||
    hint === "approval_approver" ||
    hint === "approval_note_needed"
  )
    return { error: "invalid", message: (err as Error).message };
  if (hint === "recipient_duplicate") return { error: "duplicate", message: (err as Error).message };
  if (hint === "recipient_not_found") return { error: "not_found", message: "That recipient isn't on this agreement." };
  if (code === "22023") return { error: "invalid", message: (err as Error).message };
  if (code === "23503") return { error: "not_found", message: "That client, matter or person isn't there, or is behind a wall." };
  if (code === "23505") {
    // postgres.js (hosted) names it constraint_name; PGlite (local) names it constraint.
    const e = err as { constraint_name?: unknown; constraint?: unknown } | null;
    const constraint = e?.constraint_name ?? e?.constraint;
    if (constraint === "agreement_recipients_signer_role_idx") {
      return { error: "duplicate", message: "Someone already signs as that party. Each party has one signer." };
    }
    if (constraint === "agreement_templates_firm_name_idx") return { error: "duplicate", message: "The firm already has a template by that name." };
    if (constraint === "agreement_clauses_firm_title_idx") return { error: "duplicate", message: "The library already has a clause by that title." };
    return { error: "duplicate", message: "That recipient is already on this agreement." };
  }
  if (code === "23514" || code === "22001" || code === "22P02") return { error: "invalid", message: (err as Error).message };
  if (code === "42501") {
    const message = (err as Error).message;
    // The database's own words where they're for people ("Only a lawyer sends agreements."), not a policy's.
    return { error: "forbidden", message: /^[A-Z].*\.$/.test(message) ? message : "You can't do that." };
  }
  return { error: "failed", message: "Something went wrong. Try again." };
}

/**
 * Runs an action as the signed-in member. `via` says who asked: an action needing a lawyer's approval never runs
 * from the chat; it comes back as approval_required, for the chat to show as a proposal.
 */
export async function runAgreementAction<N extends AgreementActionName>(
  name: N,
  input: unknown,
  via: "ui" | "chat" = "ui",
): Promise<ActionResult> {
  if (!isAgreementAction(name)) return { ok: false, error: "invalid", message: `No action ${String(name)}.` };
  const parsed = parseAgreementAction(name, input);
  if (!parsed.ok) return { ok: false, error: "invalid", message: parsed.error };
  if (via === "chat" && (AGREEMENT_ACTIONS[name].approval as string) === "lawyer") {
    return { ok: false, error: "approval_required", message: "A lawyer approves this before it runs." };
  }
  const handler = HANDLERS[name] as (q: Queryable, r: AgreementReader, i: unknown) => Promise<unknown>;
  // A read sees agreements as they stand now: what's past its date expired, the reminders due queued.
  if (AGREEMENT_ACTIONS[name].effect === "read") await sweepAgreements();
  try {
    const data = await asViewer((q, viewer) => handler(q, viewer, parsed.value));
    return { ok: true, data: data ?? null };
  } catch (err) {
    unstable_rethrow(err);
    const refusal = refusalOf(err);
    if (refusal.error === "failed") console.error(`[spector] The agreement action ${name} failed`, err);
    return { ok: false, ...refusal };
  }
}

/**
 * Expires what's past its date and queues the reminders that have come due, for what the signed-in member can see:
 * pages run it before they read. Its own short transaction, so its row locks end here; a failure is logged, never
 * the page's.
 */
export async function sweepAgreements(): Promise<void> {
  try {
    await asViewer((q) => sweepAgreementsOn(q));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] The agreements sweep failed", err);
  }
}
