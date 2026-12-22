/*
 * Suggestions, as Google Docs' Suggesting mode makes them (M4 Slice 4c). Whoever edits in Suggesting mode
 * changes nothing outright: what they type is marked as an insertion, what they delete is marked as a deletion
 * and stays, struck through, and a change to a paragraph's settings is marked as a modification. Each
 * suggestion has an id, and its author on its marks; anyone who can edit accepts or rejects it, one at a time or
 * all at once. The marks are part of the document (they save with it), named as the editor library that makes
 * them names them (apps/web/src/components/docs/extensions/suggestions.ts).
 */

export const SUGGESTION_MARKS = ["insertion", "deletion", "modification"] as const;
export type SuggestionMark = (typeof SUGGESTION_MARKS)[number];

const ID = /^s\.([0-9a-z]{1,11})\.[0-9a-z]{6}$/;

/**
 * A new suggestion's id: when it was made, and six random characters. It starts with a letter: the editor
 * library reads an id that starts with digits as a number.
 */
export function newSuggestionId(now: number = Date.now(), random: () => number = Math.random): string {
  const tail = Math.floor(random() * 36 ** 6)
    .toString(36)
    .padStart(6, "0")
    .slice(-6);
  return `s.${Math.max(0, Math.floor(now)).toString(36)}.${tail}`;
}

/** When a suggestion was made, from its id; null for an id that doesn't say (one made elsewhere). */
export function suggestionMadeAt(id: unknown): Date | null {
  if (typeof id !== "string") return null;
  const match = ID.exec(id);
  if (!match) return null;
  const at = new Date(parseInt(match[1]!, 36));
  return Number.isNaN(at.getTime()) ? null : at;
}

/** What a suggestion changes, as its marks hold it. */
export interface SuggestionChange {
  /** The text it would add ("" for none). */
  inserted: string;
  /** The text it would take out ("" for none). */
  deleted: string;
  /** The settings it would change on paragraphs (attribute names), for a suggestion that changes no text. */
  settings: readonly string[];
  /** Whether it adds or takes out a paragraph break (a whole line), beside any text. */
  lines?: { added: boolean; removed: boolean };
}

export type SuggestionKind = "add" | "delete" | "replace" | "format";

export function suggestionKind(change: SuggestionChange): SuggestionKind {
  const added = change.inserted !== "" || Boolean(change.lines?.added);
  const removed = change.deleted !== "" || Boolean(change.lines?.removed);
  if (added && removed) return change.inserted === change.deleted ? "format" : "replace";
  if (added) return "add";
  if (removed) return "delete";
  return "format";
}

const QUOTE = 80;

/** Text as a card quotes it: on one line, at most 80 characters. */
export function suggestionQuote(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > QUOTE ? `${flat.slice(0, QUOTE - 1).trimEnd()}…` : flat;
}

const SETTING_NAMES: Record<string, string> = {
  textAlign: "alignment",
  level: "heading level",
  lineHeight: "line spacing",
  spaceBefore: "spacing",
  spaceAfter: "spacing",
  indent: "indent",
  firstLine: "indent",
  checked: "checklist",
  style: "paragraph style",
};

/** A setting's name as a person says it. */
const settingName = (attr: string) =>
  SETTING_NAMES[attr] ?? attr.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/**
 * What a suggestion's card says it does, as Google Docs words it: Add: “…”, Delete: “…”, Replace: “…” with
 * “…”, or Format: … .
 */
export function describeSuggestion(change: SuggestionChange): string {
  const line = (text: string, lines: boolean | undefined) =>
    text ? `“${suggestionQuote(text)}”` : lines ? "a line break" : "“”";
  switch (suggestionKind(change)) {
    case "add":
      return `Add: ${line(change.inserted, change.lines?.added)}`;
    case "delete":
      return `Delete: ${line(change.deleted, change.lines?.removed)}`;
    case "replace":
      return `Replace: ${line(change.deleted, change.lines?.removed)} with ${line(change.inserted, change.lines?.added)}`;
    case "format": {
      if (change.inserted) return `Format: “${suggestionQuote(change.inserted)}”`;
      const names = [...new Set(change.settings.map(settingName))];
      return names.length ? `Format: ${names.join(", ")}` : "Format";
    }
  }
}

/** The colors suggestions are drawn in, one per author, as Google Docs colors each person's. */
// Each at least 4.5:1 on white, as text.
export const SUGGESTION_COLORS = ["#137333", "#1967d2", "#8430ce", "#a04b00", "#b80672", "#00737a"] as const;

/** An author's color: the same for the same person everywhere. */
export function suggestionColor(author: string | null | undefined): string {
  if (!author) return SUGGESTION_COLORS[0];
  let hash = 0;
  for (let i = 0; i < author.length; i++) hash = (hash * 31 + author.charCodeAt(i)) | 0;
  return SUGGESTION_COLORS[Math.abs(hash) % SUGGESTION_COLORS.length]!;
}
