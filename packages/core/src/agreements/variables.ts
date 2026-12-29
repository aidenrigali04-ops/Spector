/*
 * Variables: the {{Client.Name}} tokens in a body. Those the record knows are filled when the agreement is made;
 * the rest (a fee, the scope) are filled by hand in the Variables panel, or by the chat. An agreement can't be
 * sent while one is empty.
 */
import { FEE_TABLE, feeRowsOf, feeTableLines, feeVariables, fillFeeRows } from "./fee-table";
import { walk, type PMDoc, type PMNode } from "./markup";

export interface VariableInfo {
  key: string;
  label: string;
  /** Filled from the record when the agreement is made, or typed by the lawyer. */
  source: "record" | "manual";
  group: "Client" | "Contact" | "Matter" | "Firm" | "Lawyer" | "Agreement" | "Terms";
}

/** Every variable Spector knows. A template may use others: they read as manual, in the Terms group. */
export const VARIABLES: readonly VariableInfo[] = [
  { key: "Client.Name", label: "Client name", source: "record", group: "Client" },
  { key: "Client.Address", label: "Client address", source: "record", group: "Client" },
  { key: "Contact.Name", label: "Contact name", source: "record", group: "Contact" },
  { key: "Contact.Email", label: "Contact email", source: "record", group: "Contact" },
  { key: "Matter.Name", label: "Matter name", source: "record", group: "Matter" },
  { key: "Matter.Number", label: "Matter number", source: "record", group: "Matter" },
  { key: "Firm.Name", label: "Firm name", source: "record", group: "Firm" },
  { key: "Lawyer.Name", label: "Responsible lawyer", source: "record", group: "Lawyer" },
  { key: "Lawyer.Email", label: "Lawyer email", source: "record", group: "Lawyer" },
  { key: "Agreement.Date", label: "Date", source: "record", group: "Agreement" },
  { key: "Engagement.Scope", label: "Scope of work", source: "manual", group: "Terms" },
  { key: "Fee.HourlyRate", label: "Hourly rate", source: "manual", group: "Terms" },
  { key: "Fee.PartnerRate", label: "Partner rate", source: "manual", group: "Terms" },
  { key: "Fee.AssociateRate", label: "Associate rate", source: "manual", group: "Terms" },
  { key: "Fee.ParalegalRate", label: "Paralegal rate", source: "manual", group: "Terms" },
  { key: "Fee.Retainer", label: "Retainer", source: "manual", group: "Terms" },
  { key: "Fee.Flat", label: "Flat fee", source: "manual", group: "Terms" },
  { key: "Fee.ContingencyPercent", label: "Contingency percentage", source: "manual", group: "Terms" },
  { key: "Counterparty.Name", label: "Other party", source: "manual", group: "Terms" },
  { key: "Nda.Purpose", label: "Purpose", source: "manual", group: "Terms" },
  { key: "Nda.TermYears", label: "Term in years", source: "manual", group: "Terms" },
  { key: "Conflict.Description", label: "The conflict", source: "manual", group: "Terms" },
];

const BY_KEY = new Map(VARIABLES.map((v) => [v.key, v]));

export const VARIABLE_KEY = /^[A-Za-z][A-Za-z0-9]*\.[A-Za-z][A-Za-z0-9]*$/;

/** What Spector knows about a key, or a manual Terms variable named after it. */
export function variableInfo(key: string): VariableInfo {
  return (
    BY_KEY.get(key) ?? {
      key,
      label: key.split(".")[1]!.replace(/([a-z])([A-Z])/g, "$1 $2"),
      source: "manual",
      group: "Terms",
    }
  );
}

/** The variables a body uses, each once, in reading order. */
export function variablesIn(doc: PMDoc): string[] {
  const seen = new Set<string>();
  for (const node of walk(doc)) {
    if (node.type === "agreementVariable" && typeof node.attrs?.key === "string") seen.add(node.attrs.key);
    else if (node.type === FEE_TABLE) for (const key of feeVariables(feeRowsOf(node))) seen.add(key);
  }
  return [...seen];
}

export type VariableValues = Record<string, string>;

/** The variables a body uses that have no value yet. */
export function missingVariables(doc: PMDoc, values: VariableValues): string[] {
  return variablesIn(doc).filter((k) => !(values[k] ?? "").trim());
}

/** The body with every variable replaced by its value, as it is sent: plain text, no tokens left. */
export function fillVariables(doc: PMDoc, values: VariableValues): PMDoc {
  const fill = (node: PMNode): PMNode => {
    if (node.type === "agreementVariable") {
      const key = String(node.attrs?.key ?? "");
      return { type: "text", text: values[key]?.trim() || `[${key}]` };
    }
    if (node.type === FEE_TABLE) return { ...node, attrs: { ...node.attrs, rows: fillFeeRows(feeRowsOf(node), values) } };
    if (!node.content) return node;
    return { ...node, content: mergeText(node.content.map(fill)) };
  };
  return fill(doc as PMNode) as PMDoc;
}

/** Adjacent text nodes with the same marks become one, as the editor would keep them. */
function mergeText(nodes: PMNode[]): PMNode[] {
  const out: PMNode[] = [];
  for (const n of nodes) {
    const last = out[out.length - 1];
    if (last && last.type === "text" && n.type === "text" && JSON.stringify(last.marks ?? []) === JSON.stringify(n.marks ?? [])) {
      out[out.length - 1] = { ...last, text: (last.text ?? "") + (n.text ?? "") };
    } else {
      out.push(n);
    }
  }
  return out;
}

/**
 * A body's plain text, one line per block and per row of a fee table, with variables as their values (or [Key]) and
 * fields as [Label], or as `field` says one reads.
 */
export function agreementText(doc: PMDoc, values: VariableValues = {}, field?: (id: string) => string | null | undefined): string {
  const lines: string[] = [];
  const inline = (n: PMNode): string => {
    if (n.type === "text") return n.text ?? "";
    if (n.type === "hardBreak") return "\n";
    if (n.type === "agreementVariable") {
      const key = String(n.attrs?.key ?? "");
      return values[key]?.trim() || `[${key}]`;
    }
    if (n.type === "agreementField") return field?.(String(n.attrs?.id ?? "")) ?? `[${String(n.attrs?.label ?? n.attrs?.kind ?? "field")}]`;
    return (n.content ?? []).map(inline).join("");
  };
  const block = (n: PMNode) => {
    if (n.type === "paragraph" || n.type === "heading") lines.push(inline(n));
    else if (n.type === FEE_TABLE) lines.push(...feeTableLines(fillFeeRows(feeRowsOf(n), values)));
    else for (const c of n.content ?? []) block(c);
  };
  for (const n of doc.content) block(n);
  return lines.join("\n");
}

/** The record's values a new agreement starts with. Empty ones are left out, so they count as missing. */
export function recordVariables(input: {
  clientName: string;
  clientAddress?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  matterName?: string | null;
  matterNumber?: string | null;
  firmName: string;
  lawyerName?: string | null;
  lawyerEmail?: string | null;
  today: Date;
  timeZone?: string;
}): VariableValues {
  const date = new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: input.timeZone ?? "UTC",
  }).format(input.today);
  const all: Record<string, string | null | undefined> = {
    "Client.Name": input.clientName,
    "Client.Address": input.clientAddress,
    "Contact.Name": input.contactName,
    "Contact.Email": input.contactEmail,
    "Matter.Name": input.matterName,
    "Matter.Number": input.matterNumber,
    "Firm.Name": input.firmName,
    "Lawyer.Name": input.lawyerName,
    "Lawyer.Email": input.lawyerEmail,
    "Agreement.Date": date,
  };
  const out: VariableValues = {};
  for (const [k, v] of Object.entries(all)) if (v && v.trim()) out[k] = v.trim();
  return out;
}
