import { VARIABLES, variableInfo, type VariableValues } from "../agreements/variables";
import type { DocJSON } from "./build";

/*
 * Merge fields (Slice 6): `{{Client.Name}}` and the rest, kept in a document as inline nodes that fill from the
 * client and matter when a document is made from a template. They are the Agreements' variables (one template
 * library for both, phase-4-templates.md): the same key means the same value in a letter and in an agreement, and
 * the record fills the same ones (`recordVariables` in ../agreements/variables.ts). A field the record can't fill
 * stays a field, flagged, for the writer to fill.
 */

/** The node's type: an inline atom with `{ key }`. */
export const MERGE_FIELD = "mergeField";

/** A field's key: `Group.Key`, as the Agreements' variables are written. */
export const MERGE_FIELD_KEY = /^[A-Za-z][A-Za-z0-9]*\.[A-Za-z][A-Za-z0-9]*$/;

export interface MergeFieldInfo {
  key: string;
  label: string;
  group: string;
  /** Filled from the client, matter, firm or lawyer when a document is made; else typed in by the writer. */
  fromRecord: boolean;
}

/** Every field Spector knows, in the Insert > Merge field menu's order. A template may hold others. */
export const MERGE_FIELDS: readonly MergeFieldInfo[] = VARIABLES.map((v) => ({
  key: v.key,
  label: v.label,
  group: v.group,
  fromRecord: v.source === "record",
}));

/** What a field is called, for its chip, the text and a download: Spector's name, or one made from its key. */
export function mergeFieldLabel(key: string): string {
  return MERGE_FIELD_KEY.test(key) ? variableInfo(key).label : key;
}

/** How an unfilled field reads in plain text: its name in brackets. */
export const mergeFieldText = (key: string): string => `[${mergeFieldLabel(key)}]`;

const keyOf = (node: DocJSON): string | null =>
  node.type === MERGE_FIELD && typeof node.attrs?.key === "string" ? node.attrs.key : null;

/** The fields a document holds, each once, in reading order. */
export function mergeFieldsIn(doc: DocJSON): string[] {
  const seen = new Set<string>();
  const visit = (node: DocJSON) => {
    const key = keyOf(node);
    if (key) seen.add(key);
    node.content?.forEach(visit);
  };
  visit(doc);
  return [...seen];
}

/**
 * The document with each field the values fill replaced by its value, as text with the field's own marks; the rest
 * stay fields. `missing`: the keys left, each once, in reading order.
 */
export function fillMergeFields(doc: DocJSON, values: VariableValues): { content: DocJSON; missing: string[] } {
  const fill = (node: DocJSON): DocJSON => {
    if (!node.content) return node;
    const content: DocJSON[] = [];
    for (const child of node.content) {
      const key = keyOf(child);
      const value = key ? values[key]?.trim() : undefined;
      const next: DocJSON = value
        ? { type: "text", text: value, ...(child.marks?.length ? { marks: child.marks } : {}) }
        : fill(child);
      const last = content[content.length - 1];
      if (
        next.type === "text" &&
        last?.type === "text" &&
        JSON.stringify(last.marks ?? []) === JSON.stringify(next.marks ?? [])
      )
        content[content.length - 1] = { ...last, text: (last.text ?? "") + (next.text ?? "") };
      else content.push(next);
    }
    return { ...node, content };
  };
  const content = fill(doc);
  return { content, missing: mergeFieldsIn(content) };
}
