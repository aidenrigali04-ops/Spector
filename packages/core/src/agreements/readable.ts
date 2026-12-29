import type { DocJSON } from "../docs/build";
import { passagesOf, plainPassage, type DocPassage } from "../docs/passages";
import { feeRowsOf, feeTableLines, fillFeeRows, FEE_TABLE } from "./fee-table";
import { FIELD_INFO, type FieldKind } from "./fields";
import { roleLabel } from "./library";
import { walk, type PMDoc, type PMNode } from "./markup";
import { VARIABLE_KEY, variableInfo, type VariableValues } from "./variables";

/*
 * An agreement's text for Spector to read and reword (AI in Agreements). Docs' readers (packages/core/src/docs: passages,
 * stretches to rewrite) take what a chip reads as from its `label`. So a variable is given its value there and a signer's
 * field what it is, and nothing else changes: every block, and every place in one, is where it was.
 */

/** What a variable reads as: its value, or its name in brackets while it's empty. */
export const variableReads = (n: PMNode, values: VariableValues): string => {
  const key = String(n.attrs?.key ?? "");
  return values[key]?.trim() || `[${VARIABLE_KEY.test(key) ? variableInfo(key).label : "Variable"}]`;
};

/** What a signer's field reads as: never what they'd put in it. "[Signature, for Client to fill in]". */
export const fieldReads = (n: PMNode, roles: Readonly<Record<string, string>>): string => {
  const kind = n.attrs?.kind as FieldKind;
  const role = String(n.attrs?.role ?? "");
  const own = typeof n.attrs?.label === "string" ? n.attrs.label.trim() : "";
  return `[${own || FIELD_INFO[kind]?.label || "Field"}, for ${roles[role] ?? roleLabel(role)} to fill in]`;
};

/** The same text, with each variable and signer's field carrying what it reads as. */
export function readableBody(doc: PMDoc, values: VariableValues, roles: Readonly<Record<string, string>> = {}): PMDoc {
  const read = (n: PMNode): PMNode => {
    if (n.type === "agreementVariable") return { ...n, attrs: { ...n.attrs, label: variableReads(n, values) } };
    if (n.type === "agreementField") return { ...n, attrs: { ...n.attrs, label: fieldReads(n, roles) } };
    return n.content ? { ...n, content: n.content.map(read) } : n;
  };
  return { ...doc, content: doc.content.map(read) };
}

/** What each fee table in it says, a line for each row and its total: a table has no text of its own to read. */
export const feeLinesIn = (doc: PMDoc, values: VariableValues): string[] =>
  [...walk(doc)].flatMap((n) => (n.type === FEE_TABLE ? feeTableLines(fillFeeRows(feeRowsOf(n), values)) : []));

/** A draft as Spector reads it: its text block for block, the same as passages, and from `fees` on, a passage for each line of its fee tables. */
export function agreementPassages(doc: PMDoc, values: VariableValues, roles: Readonly<Record<string, string>> = {}): { content: DocJSON; passages: DocPassage[]; fees: number } {
  const content = readableBody(doc, values, roles) as DocJSON;
  const text = passagesOf(content);
  // An empty paragraph is counted and isn't a passage, so the numbers go on from the last one's and not from how many there are.
  const first = (text.at(-1)?.index ?? -1) + 1;
  return { content, passages: [...text, ...feeLinesIn(doc, values).map((line, i) => plainPassage(first + i, line, "Fee table"))], fees: text.length };
}

/** Whose each party's fields are, by the party's key: the name of the person who signs as it. */
export const partyNames = (recipients: readonly { role_key: string | null; name: string }[]): Record<string, string> =>
  Object.fromEntries(recipients.toReversed().flatMap((r) => (r.role_key ? [[r.role_key, r.name]] : [])));
