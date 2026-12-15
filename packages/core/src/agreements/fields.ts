/* The fields a recipient fills in, as PandaDoc's Fillable fields panel lists them. */
import { walk, type PMDoc } from "./markup";

export const FIELD_KINDS = ["signature", "initials", "date", "name", "email", "text", "checkbox", "dropdown"] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

export const FIELD_INFO: Record<FieldKind, { label: string; hint: string; autofill: boolean }> = {
  signature: { label: "Signature", hint: "Drawn, typed or uploaded.", autofill: false },
  initials: { label: "Initials", hint: "Their initials, drawn or typed.", autofill: false },
  date: { label: "Date signed", hint: "Filled in when they sign.", autofill: true },
  name: { label: "Name", hint: "Their full name, from the recipient.", autofill: true },
  email: { label: "Email", hint: "Their email, from the recipient.", autofill: true },
  text: { label: "Text", hint: "A line they type.", autofill: false },
  checkbox: { label: "Checkbox", hint: "A box they tick.", autofill: false },
  dropdown: { label: "Dropdown", hint: "One choice from a list.", autofill: false },
};

export interface AgreementField {
  id: string;
  kind: FieldKind;
  /** The party who fills it ("client", "firm"): the recipient whose role_key matches. */
  role: string;
  required: boolean;
  label: string | null;
  /** A dropdown's choices, in the order the signer sees them; null for every other kind, and for a dropdown the signer types. */
  choices: string[] | null;
}

/** A dropdown offers at most this many choices, each at most this long. */
export const MAX_CHOICES = 25;
export const MAX_CHOICE_LENGTH = 80;

/** What a new dropdown offers until its choices are written, as PandaDoc's does. */
export const DEFAULT_CHOICES: readonly string[] = ["Option 1", "Option 2"];

/**
 * A dropdown's choices, tidied: each on one line of at most 80 characters, blanks dropped, each once (case
 * ignored), at most 25. None left is null: the signer types an answer, as before dropdowns had choices.
 */
export function cleanChoices(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of raw) {
    if (typeof c !== "string") continue;
    // Cut by characters, not UTF-16 units, so an emoji at the edge isn't split into half a character.
    const choice = Array.from(c.replace(/\s+/g, " ").trim()).slice(0, MAX_CHOICE_LENGTH).join("").trim();
    if (!choice || seen.has(choice.toLowerCase())) continue;
    seen.add(choice.toLowerCase());
    out.push(choice);
    if (out.length === MAX_CHOICES) break;
  }
  return out.length > 0 ? out : null;
}

/** A new field as the editor places it: required but a checkbox, unlabelled, and a dropdown with two choices to rename. */
export function newFieldAttrs(kind: FieldKind, role: string, id: string | null) {
  return { id, kind, role, required: kind !== "checkbox", label: null, choices: kind === "dropdown" ? [...DEFAULT_CHOICES] : null };
}

/** The fields placed in a body, in reading order. */
export function fieldsIn(doc: PMDoc): AgreementField[] {
  const out: AgreementField[] = [];
  for (const node of walk(doc)) {
    if (node.type !== "agreementField") continue;
    const a = node.attrs ?? {};
    if (typeof a.id !== "string" || typeof a.role !== "string" || !FIELD_KINDS.includes(a.kind as FieldKind)) continue;
    out.push({
      id: a.id,
      kind: a.kind as FieldKind,
      role: a.role,
      required: a.required !== false,
      label: typeof a.label === "string" ? a.label : null,
      choices: a.kind === "dropdown" ? cleanChoices(a.choices) : null,
    });
  }
  return out;
}

/** How many fields each party has to fill, by role key. */
export function fieldCountsByRole(doc: PMDoc): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of fieldsIn(doc)) out[f.role] = (out[f.role] ?? 0) + 1;
  return out;
}

/** The eight recipient colours, by index: the editor tints each recipient's fields with theirs. */
export const RECIPIENT_COLORS = [
  { name: "Blue", fill: "#e8efff", edge: "#2457f5", ink: "#1a3fb8" },
  { name: "Amber", fill: "#fff4dc", edge: "#c98a00", ink: "#7a5400" },
  { name: "Green", fill: "#e3f6ea", edge: "#1e8e4f", ink: "#14663a" },
  { name: "Violet", fill: "#f0e9ff", edge: "#7246d6", ink: "#5230a6" },
  { name: "Rose", fill: "#ffe8ee", edge: "#d23a68", ink: "#9c1f47" },
  { name: "Teal", fill: "#e0f5f5", edge: "#138a8a", ink: "#0c6464" },
  { name: "Orange", fill: "#ffece0", edge: "#d4600f", ink: "#9a4205" },
  { name: "Slate", fill: "#eef1f5", edge: "#5b6b82", ink: "#3d4a5c" },
] as const;
