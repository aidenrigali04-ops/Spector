import { fieldsIn, VARIABLES, type PMDoc } from "@spector/core/agreements";
import type { AgreementDetail } from "@/server/agreements/queries";

/* Who fills a draft's fields, for the Fields panel and the editor: no Tiptap here, so a sent agreement's page stays light. */

/** The drag type a field from the Fields panel carries: `{ kind, role }` as JSON. */
export const FIELD_DRAG_TYPE = "application/x-spector-agreement-field";

/** A party who fills fields: a recipient who signs as it, or a role the text names with no recipient yet. */
export interface Party {
  role: string;
  label: string;
  color: number | null;
}

export const roleName = (role: string) => role.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export function partiesOf(a: Pick<AgreementDetail, "recipients">, doc: PMDoc): Party[] {
  const out: Party[] = [];
  for (const r of a.recipients) {
    if (!r.role_key || out.some((p) => p.role === r.role_key)) continue;
    out.push({ role: r.role_key, label: r.name, color: r.color });
  }
  for (const f of fieldsIn(doc)) {
    if (out.some((p) => p.role === f.role)) continue;
    out.push({ role: f.role, label: roleName(f.role), color: null });
  }
  if (out.length === 0) out.push({ role: "client", label: "Client", color: null });
  return out;
}

/** In a template or a clause a variable is a placeholder the record fills later: drawn as what it stands for. */
export const PLACEHOLDERS: Record<string, string> = Object.fromEntries(VARIABLES.map((v) => [v.key, v.label]));
