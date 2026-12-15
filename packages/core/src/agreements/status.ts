/* An agreement's status, as PandaDoc names them, minus approval and payment (their slices add them). */

export const AGREEMENT_STATUSES = ["draft", "sent", "viewed", "completed", "declined", "expired", "voided"] as const;
export type AgreementStatus = (typeof AGREEMENT_STATUSES)[number];

/** The status list's order on the home, after All. */
export const STATUS_ORDER: readonly AgreementStatus[] = AGREEMENT_STATUSES;

/** How each status reads on a pill: its word, a tone the UI maps to colour, and what it means. */
export const STATUS_INFO: Record<
  AgreementStatus,
  { label: string; tone: "neutral" | "blue" | "ok" | "warn" | "danger" | "muted"; hint: string }
> = {
  draft: { label: "Draft", tone: "neutral", hint: "Not sent yet. Only the firm can see it." },
  sent: { label: "Sent", tone: "blue", hint: "Waiting for recipients to open it." },
  viewed: { label: "Viewed", tone: "blue", hint: "Opened, not finished." },
  completed: { label: "Completed", tone: "ok", hint: "Everyone has signed." },
  declined: { label: "Declined", tone: "danger", hint: "A recipient declined to sign." },
  expired: { label: "Expired", tone: "warn", hint: "Its signing deadline passed." },
  voided: { label: "Voided", tone: "muted", hint: "Withdrawn by the firm. Its links no longer work." },
};

export function isAgreementStatus(value: unknown): value is AgreementStatus {
  return typeof value === "string" && (AGREEMENT_STATUSES as readonly string[]).includes(value);
}

/** Out for signature: someone outside the firm has it and hasn't finished. */
export function isOut(status: AgreementStatus): boolean {
  return status === "sent" || status === "viewed";
}

/** Nothing more will happen to it: finished, refused, lapsed or withdrawn. */
export function isClosed(status: AgreementStatus): boolean {
  return status === "completed" || status === "declined" || status === "expired" || status === "voided";
}

export const RECIPIENT_ROLES = ["signer", "approver", "cc"] as const;
export type RecipientRole = (typeof RECIPIENT_ROLES)[number];

export const RECIPIENT_ROLE_LABELS: Record<RecipientRole, string> = {
  signer: "Signer",
  approver: "Approver",
  cc: "CC",
};

export const RECIPIENT_STATUSES = ["pending", "sent", "viewed", "signed", "approved", "declined"] as const;
export type RecipientStatus = (typeof RECIPIENT_STATUSES)[number];

export const RECIPIENT_STATUS_LABELS: Record<RecipientStatus, string> = {
  pending: "Not sent",
  sent: "Sent",
  viewed: "Viewed",
  signed: "Signed",
  approved: "Approved",
  declined: "Declined",
};

/** How many of the signers have signed: "1 of 2 signed". CCs don't count. */
export function signedCount(recipients: readonly { role: RecipientRole; status: RecipientStatus }[]): {
  signed: number;
  of: number;
} {
  const signers = recipients.filter((r) => r.role !== "cc");
  return { signed: signers.filter((r) => r.status === "signed" || r.status === "approved").length, of: signers.length };
}

/** The trail's step kinds, as the History panel words them. */
export const EVENT_LABELS: Record<string, string> = {
  created: "Created",
  edited: "Edited",
  sent: "Sent",
  viewed: "Viewed",
  signed: "Signed",
  approved: "Approved",
  declined: "Declined",
  completed: "Completed",
  voided: "Voided",
  reverted: "Reverted to draft",
  reminded: "Reminded",
  expired: "Expired",
  deleted: "Removed",
  restored: "Restored",
  link_copied: "Signing link copied",
  reassigned: "Recipient changed",
  hosted: "Opened to sign in person",
  access_set: "Access code",
  verified: "Access code entered",
  access_locked: "Access code locked",
  approval_requested: "Sent for approval",
  approval_given: "Approved to send",
  approval_changes: "Changes asked for",
  approval_withdrawn: "Approval request withdrawn",
};

/** What the trail adds to a step of an approval to send: who was asked, and what they said. */
export function approvalText(kind: string, details: Record<string, unknown>): string | null {
  const note = typeof details.note === "string" && details.note ? `: “${details.note}”` : "";
  if (kind === "approval_requested")
    return typeof details.approver === "string" ? `Of ${details.approver}${note}` : null;
  if (kind === "approval_withdrawn")
    return typeof details.approver === "string" ? `It was waiting on ${details.approver}` : null;
  if (kind === "approval_given" || kind === "approval_changes") {
    const asked =
      typeof details.requested_by === "string" ? `Asked by ${details.requested_by}` : "";
    return asked || note ? `${asked}${asked ? note : note.slice(2)}` : null;
  }
  return null;
}

/** What the trail adds to a step about an access code: for whom it was set, changed or removed, or why it locked. */
export function accessText(kind: string, details: Record<string, unknown>): string | null {
  if (kind === "access_locked") return "Five wrong tries in a row: locked for 15 minutes";
  if (kind !== "access_set" || typeof details.name !== "string") return null;
  if (details.removed && details.reason === "email_changed") return `Removed for ${details.name}: their email changed`;
  return `${details.removed ? "Removed" : details.changed ? "Changed" : "Set"} for ${details.name}`;
}

/**
 * What the trail adds to a step about signing in person: whom a sitting was opened for, or that a step was done
 * in person and who hosted it. Null for any other step.
 */
export function inPersonText(kind: string, details: Record<string, unknown>): string | null {
  if (kind === "hosted") return typeof details.name === "string" ? `For ${details.name}` : null;
  if (details.in_person !== true) return null;
  return typeof details.host === "string" ? `In person, hosted by ${details.host}` : "In person";
}

/** A "Recipient changed" step, as the trail and the certificate word it: who was replaced by whom. */
export function reassignedText(details: Record<string, unknown>): string | null {
  const { from_name, from_email, to_name, to_email } = details;
  if (typeof from_name !== "string" || typeof to_name !== "string") return null;
  const who = (name: string, email: unknown) => (typeof email === "string" ? `${name} (${email})` : name);
  return `${who(from_name, from_email)} → ${who(to_name, to_email)}`;
}
