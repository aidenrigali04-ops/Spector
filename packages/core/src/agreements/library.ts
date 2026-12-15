/*
 * The firm's library, as PandaDoc's templates and content library: templates (a document and the parties who sign
 * it) and clauses (passages dropped into any draft). Spector's starters are markup; the firm's own are documents.
 */
import { z } from "zod";

import { ROLE_KEY } from "./body";
import { fieldsIn } from "./fields";
import { markupToDoc, type PMDoc } from "./markup";
import type { RecipientRole } from "./status";

export const TEMPLATE_CATEGORIES = ["engagement", "fees", "confidentiality", "conflicts", "other"] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];
export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
  engagement: "Engagement",
  fees: "Fees",
  confidentiality: "Confidentiality",
  conflicts: "Conflicts",
  other: "Other",
};

export const CLAUSE_CATEGORIES = ["scope", "fees", "confidentiality", "conflicts", "liability", "termination", "disputes", "general"] as const;
export type ClauseCategory = (typeof CLAUSE_CATEGORIES)[number];
export const CLAUSE_CATEGORY_LABELS: Record<ClauseCategory, string> = {
  scope: "Scope",
  fees: "Fees",
  confidentiality: "Confidentiality",
  conflicts: "Conflicts",
  liability: "Liability",
  termination: "Ending",
  disputes: "Disputes",
  general: "General",
};

/** A party a template is signed by: its key (which the template's fields name), what it's called, and how it signs. */
export const templateRole = z.object({
  key: z.string().regex(ROLE_KEY, "A party's key is lowercase letters, digits and underscores (like client or party_a)."),
  label: z.string().trim().min(1).max(60),
  kind: z.enum(["signer", "approver"]).default("signer"),
});
export type TemplateRole = z.output<typeof templateRole>;

/** 1 to 10 parties, each key once: the database holds templates to the same. */
export const templateRoles = z
  .array(templateRole)
  .min(1, "Name at least one party who signs.")
  .max(10)
  .refine((roles) => new Set(roles.map((r) => r.key)).size === roles.length, "Each party appears once.");

/** "party_a" → "Party a": a key read as a label, for a party nobody has named. */
export const roleLabel = (key: string) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** A key for a newly named party: "Opposing counsel" → "opposing_counsel", made unique among `taken`. */
export function roleKeyFor(label: string, taken: string[]): string {
  const base =
    label
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .replace(/^(\d)/, "p_$1")
      .slice(0, 36) || "party";
  let key = base;
  for (let n = 2; taken.includes(key); n += 1) key = `${base}_${n}`;
  return key;
}

/**
 * The parties an agreement saved as a template is signed by: each recipient's party in signing order (as they
 * sign it), then any party the text gives fields to with nobody signing as it yet.
 */
export function rolesFromAgreement(
  recipients: { role: RecipientRole; role_key: string | null; signing_order: number }[],
  doc: PMDoc,
): TemplateRole[] {
  const out: TemplateRole[] = [];
  for (const r of [...recipients].sort((a, b) => a.signing_order - b.signing_order)) {
    if (!r.role_key || r.role === "cc" || out.some((x) => x.key === r.role_key)) continue;
    out.push({ key: r.role_key, label: roleLabel(r.role_key), kind: r.role === "approver" ? "approver" : "signer" });
  }
  for (const f of fieldsIn(doc)) {
    if (!out.some((x) => x.key === f.role)) out.push({ key: f.role, label: roleLabel(f.role), kind: "signer" });
  }
  if (out.length === 0) out.push({ key: "client", label: "Client", kind: "signer" });
  return out.slice(0, 10);
}

/** Parties the text gives fields to that the template doesn't name: they'd have nobody to sign as them. */
export function unnamedParties(roles: { key: string }[], doc: PMDoc): string[] {
  const named = new Set(roles.map((r) => r.key));
  return [...new Set(fieldsIn(doc).map((f) => f.role))].filter((k) => !named.has(k));
}

/** Who signs a blank agreement, until its recipients say otherwise. */
export const BLANK_ROLES: TemplateRole[] = [
  { key: "client", label: "Client", kind: "signer" },
  { key: "firm", label: "Firm", kind: "signer" },
];

/** A blank agreement: an empty page to write on, with a line for the client and the firm to sign under it. */
export function blankAgreement(): PMDoc {
  const signing = markupToDoc("**{{Client.Name}}**\n\n[[signature:client]]\n\n[[date:client]]\n\n**{{Firm.Name}}**\n\n[[signature:firm]]\n\n[[date:firm]]");
  return { ...signing, content: [{ type: "paragraph" }, ...signing.content] };
}
