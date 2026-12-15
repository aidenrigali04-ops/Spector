/*
 * An agreement in plain text, as a question about it carries it: where it stands, who signs and in what order, what
 * still stops it, then its words as they read now. Names are there; emails, links and the firm's notes are not.
 */
import { RECIPIENT_ROLE_LABELS, STATUS_INFO, type AgreementStatus, type RecipientRole, type RecipientStatus } from "./status";
import { FIELD_INFO, type AgreementField } from "./fields";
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
}

const STANDS: Record<SigningStep["state"], string> = { done: "done", current: "now", todo: "to come", stopped: "stopped here", skipped: "not reached" };

export function agreementBrief(a: BriefAgreement, steps: readonly SigningStep[], problems: readonly string[]): string {
  const signer = new Map(a.recipients.flatMap((r) => (r.role_key ? [[r.role_key, r.name] as const] : [])));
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
  if (a.fields.length > 0) {
    lines.push("", "Fields to fill in:");
    for (const f of a.fields) {
      const place = places[f.id];
      lines.push(`- ${f.label ?? FIELD_INFO[f.kind].label} for ${signer.get(f.role) ?? f.role.replace(/_/g, " ")}${place ? `, ${place === "At the end" ? "at the end" : `in ${place}`}` : ""}${f.required ? "" : " (optional)"}`);
    }
  }
  if (problems.length > 0) lines.push("", "Before it can be sent:", ...problems.map((p) => `- ${p}`));
  lines.push("", "The agreement's text (a name in [brackets] is a blank or a field):", "", agreementText(a.content, a.variables));
  return lines.join("\n");
}
