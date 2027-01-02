import { fold } from "../crm/search";
import type { DocJSON } from "./build";
import { FOOTNOTE, footnoteText } from "./footnotes";
import { MERGE_FIELD, mergeFieldText } from "./merge-fields";

/** Searched and previewed, a document's text stops here. Compared or copied, it's `whole`. */
const MAX_LENGTH = 200_000;

/** The text of one block: text nodes, plus the label of any inline node (a chip) that has one. Not its footnotes'. */
export function inlineText(node: DocJSON): string {
  if (typeof node.text === "string") return node.text;
  if (node.type === FOOTNOTE) return "";
  if (node.type === "hardBreak") return "\n";
  // An unfilled merge field reads as its name in brackets: "[Retainer]".
  if (node.type === MERGE_FIELD) return mergeFieldText(String(node.attrs?.key ?? ""));
  if (node.content) return node.content.map(inlineText).join("");
  const label = node.attrs?.label;
  return typeof label === "string" ? label : "";
}

/**
 * The blocks that hold text: each is one line of the body text, one entry the outline can point to
 * (by its place among them), and one line find searches.
 */
export const TEXT_BLOCK_TYPES: ReadonlySet<string> = new Set(["paragraph", "heading", "codeBlock"]);

function collect(node: DocJSON, lines: string[], footnotes: boolean): void {
  if (!TEXT_BLOCK_TYPES.has(node.type ?? "") && node.content) {
    for (const child of node.content) collect(child, lines, footnotes);
    return;
  }
  const line = inlineText(node);
  if (line) lines.push(line);
  if (!footnotes) return;
  for (const child of node.content ?? []) {
    const note = child.type === FOOTNOTE ? footnoteText(child) : "";
    if (note) lines.push(note);
  }
}

/**
 * The document as it stands: everything a waiting suggestion would put in is left out (words, or a whole block), and
 * what one would take out is still there. What a reader is told the document says, before anyone accepts a change.
 */
export function standingDocument(node: DocJSON): DocJSON {
  if (!node.content) return node;
  const kept = node.content.filter((child) => !child.marks?.some((m) => m.type === "insertion")).map(standingDocument);
  return { ...node, content: kept };
}

/**
 * The plain text of a document: one line per block (list items included), chip labels in place, and each footnote
 * on a line of its own after its block's (left out for a preview: `footnotes: false`). `whole` is for comparing two
 * texts and for copying one: cut short, a change near a long agreement's end would read as no change.
 */
export function bodyText(content: DocJSON, { footnotes = true, whole = false } = {}): string {
  const lines: string[] = [];
  collect(content, lines, footnotes);
  const text = lines.join("\n");
  return whole ? text : text.slice(0, MAX_LENGTH);
}

/**
 * About `length` characters of the text around the first case- and accent-blind match of the query,
 * with … where it was cut; null when the query is empty or isn't in the text.
 */
export function snippet(text: string, query: string, length = 140): string | null {
  const needle = fold(query.trim());
  if (!needle) return null;

  const flat = text.replace(/\s+/g, " ").trim();
  // Fold letter by letter (a base letter and its marks together), remembering where each folded
  // character came from, since folding can change the length.
  let folded = "";
  const origin: number[] = [];
  for (const m of flat.matchAll(/\P{M}\p{M}*/gu)) {
    const piece = fold(m[0]);
    for (let i = 0; i < piece.length; i++) origin.push(m.index);
    folded += piece;
  }
  const at = folded.indexOf(needle);
  if (at < 0) return null;

  const start = origin[at] ?? 0;
  const matchEnd = origin[at + needle.length - 1] ?? start;
  const center = Math.round((start + matchEnd) / 2);
  const to = Math.min(flat.length, Math.max(0, center - Math.floor(length / 2)) + length);
  const from = Math.max(0, to - length);
  return `${from > 0 ? "…" : ""}${flat.slice(from, to).trim()}${to < flat.length ? "…" : ""}`;
}
