/*
 * An agreement in plain text, as a question about it carries it: where it stands, who signs and in what order, what
 * still stops it, then its words as they read now, with what its signers filled in. Names are there; emails, links and
 * the firm's notes are not.
 */
import { isOut, RECIPIENT_ROLE_LABELS, STATUS_INFO, type AgreementStatus, type RecipientRole, type RecipientStatus } from "./status";
import { FIELD_INFO, type AgreementField, type FieldKind } from "./fields";
import type { PMDoc } from "./markup";
import { fieldPlaces } from "./places";
import { stepNow, type SigningStep } from "./steps";
import { agreementText, type VariableValues } from "./variables";

export interface BriefAgreement {
  title: string;
  status: AgreementStatus;
  client_name: string;
  matter_title: string | null;
  content: PMDoc;
  variables: VariableValues;
  fields: readonly AgreementField[];
  recipients: readonly { name: string; role: RecipientRole; role_key: string | null; status: RecipientStatus }[];
  /** What the signers filled in, once it's out. */
  values?: readonly { field_id: string; kind: FieldKind; value: string | null }[];
}

const STANDS: Record<SigningStep["state"], string> = { done: "done", current: "now", todo: "to come", stopped: "stopped here", skipped: "not reached" };

export function agreementBrief(a: BriefAgreement, steps: readonly SigningStep[], problems: readonly string[]): string {
  const signer = new Map(a.recipients.flatMap((r) => (r.role_key && r.role === "signer" ? [[r.role_key, r] as const] : [])));
  const values = new Map((a.values ?? []).map((v) => [v.field_id, v]));
  const draft = a.status === "draft";
  const named = (f: AgreementField) => f.label ?? FIELD_INFO[f.kind].label;
  const whose = (f: AgreementField) => signer.get(f.role)?.name ?? f.role.replace(/_/g, " ");

  /** A field as the signed copy shows it, or null while it's still to fill in. */
  const reads = (f: AgreementField): string | null => {
    const v = values.get(f.id);
    if (draft || (!v && signer.get(f.role)?.status !== "signed")) return null;
    // An optional one with nothing kept for it was left empty: signing the rest is not signing that.
    const made = v !== undefined || f.required;
    if (f.kind === "signature" && made) return `[signed by ${whose(f)}]`;
    if (f.kind === "initials" && made) return `[initialled by ${whose(f)}]`;
    if (f.kind === "checkbox") return `[${f.label ? `${f.label}: ` : ""}${v?.value === "true" ? "ticked" : "not ticked"}]`;
    if (!v?.value?.trim()) return `[${named(f)}: left empty]`;
    return f.kind === "email" ? "[email given]" : v.value.trim();
  };
  const read = new Map(a.fields.map((f) => [f.id, reads(f)]));
  const open = a.fields.filter((f) => (draft || isOut(a.status)) && read.get(f.id) === null);
  const places = fieldPlaces(a.content, a.variables);
  const lines = [
    `Agreement: ${a.title}`,
    `Client: ${a.client_name}`,
    ...(a.matter_title ? [`Matter: ${a.matter_title}`] : []),
    `Status: ${STATUS_INFO[a.status].label}, step ${stepNow(steps)} of ${steps.length}`,
    "",
    "Steps:",
    ...steps.map((s, i) => `${i + 1}. ${s.label}${s.names ? ` (${s.names})` : ""}: ${s.detail} (${STANDS[s.state]})`),
    "",
    "People on it:",
    ...(a.recipients.length > 0 ? a.recipients.map((r) => `- ${r.name}, ${RECIPIENT_ROLE_LABELS[r.role].toLowerCase()}`) : ["- No one yet"]),
  ];
  if (open.length > 0) {
    lines.push("", draft ? "Fields to fill in:" : "Fields still to fill in:");
    for (const f of open) {
      const place = places[f.id];
      lines.push(`- ${named(f)} for ${whose(f)}${place ? `, ${place === "At the end" ? "at the end" : `in ${place}`}` : ""}${f.required ? "" : " (optional)"}`);
    }
  }
  if (problems.length > 0) lines.push("", "Before it can be sent:", ...problems.map((p) => `- ${p}`));
  const brackets = draft ? "a name in [brackets] is a blank or a field" : "with what the signers filled in; [brackets] are a signature, or a field nobody filled in";
  lines.push("", `The agreement's text (${brackets}):`, "", agreementText(a.content, a.variables, (id) => read.get(id)));
  return lines.join("\n");
}
