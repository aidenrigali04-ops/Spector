/*
 * Approval before anything leaves (O: Firm operations, slice 1): the words the case outbox uses, and the package
 * a member copies to hand it off. Browser-safe; the database decides every state.
 */

export const RELEASE_KINDS = ["advice", "filing", "client_message", "internal"] as const;
export type ReleaseKind = (typeof RELEASE_KINDS)[number];

export const RELEASE_STATUSES = [
  "draft",
  "awaiting_approval",
  "approved",
  "handed_off",
  "confirmed",
  "failed",
  "delivery_unknown",
] as const;
export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

export const RELEASE_KIND_LABELS: Record<ReleaseKind, string> = {
  advice: "Advice",
  filing: "Filing",
  client_message: "Client message",
  internal: "Internal",
};

export const RELEASE_STATUS_LABELS: Record<ReleaseStatus, string> = {
  draft: "Draft",
  awaiting_approval: "Awaiting approval",
  approved: "Approved",
  handed_off: "Handed off",
  confirmed: "Confirmed",
  failed: "Failed",
  delivery_unknown: "Delivery unknown",
};

/** The parts of a package an approval is of, as the database names them, in words. */
export const RELEASE_PART_LABELS: Record<string, string> = {
  kind: "what it is",
  purpose: "its purpose",
  document: "the document",
  recipients: "who it goes to",
  attachments: "an attachment",
  facts: "a cited fact",
  expires_at: "how long the approval lasts",
};

export const isReleaseKind = (v: unknown): v is ReleaseKind => typeof v === "string" && (RELEASE_KINDS as readonly string[]).includes(v);
export const isReleaseStatus = (v: unknown): v is ReleaseStatus =>
  typeof v === "string" && (RELEASE_STATUSES as readonly string[]).includes(v);

/** "who it goes to and a cited fact": what changed since the approval, for the line that says it no longer holds. */
export function changedPartsText(parts: readonly string[]): string {
  const words = parts.map((p) => RELEASE_PART_LABELS[p] ?? p);
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

export interface ReleasePackage {
  title: string;
  kind: ReleaseKind;
  purpose: string;
  recipients: { name: string; address: string }[];
  document: { title: string; url: string };
  attachments: { title: string; url: string }[];
  approvedBy: string | null;
}

/**
 * What a member copies to hand a package off (into their own email, a court's filing system, a cover note): who it
 * goes to, the document and attachments with their links, and who approved it. Plain text, one item to a line.
 */
export function packageText(p: ReleasePackage): string {
  const lines = [
    `${RELEASE_KIND_LABELS[p.kind]}: ${p.title}`,
    "",
    `To: ${p.recipients.map((r) => `${r.name} <${r.address}>`).join("; ")}`,
    `Purpose: ${p.purpose}`,
    "",
    `Document: ${p.document.title} ${p.document.url}`,
    ...p.attachments.map((a) => `Attachment: ${a.title} ${a.url}`),
  ];
  if (p.approvedBy) lines.push("", `Approved by ${p.approvedBy}`);
  return lines.join("\n");
}
