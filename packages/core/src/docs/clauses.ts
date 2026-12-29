import { FEE_TABLE, feeAmountText, feePrice, feeRowsOf, feeTotal, feeWords, HOURLY_NOTE } from "../agreements/fee-table";
import { FIELD_INFO, FIELD_KINDS, type FieldKind } from "../agreements/fields";
import { roleLabel } from "../agreements/library";
import type { PMDoc, PMMark, PMNode } from "../agreements/markup";
import { formatMoney } from "../billing/money";
import type { DocJSON } from "./build";
import { TABLE_OF_CONTENTS } from "./contents";
import { withoutDrafted } from "./draft";
import { FOOTNOTE } from "./footnotes";
import { IMAGE } from "./images";
import { MERGE_FIELD, MERGE_FIELD_KEY } from "./merge-fields";
import { numberDocument } from "./numbering";
import { SUGGESTION_MARKS } from "./suggestions";
import { bodyText, inlineText, TEXT_BLOCK_TYPES } from "./text";

/*
 * One clause library for Docs and Agreements (Slice 6b): the Agreements' `agreement_clauses`. Agreements and the chat
 * read every clause as an agreement's body, which holds paragraphs, headings, lists, bold, italic, underline and
 * variables. A clause saved from Docs keeps its own JSON beside that body, so its numbering, tables, alignment and
 * colors come back when it goes into a document. This file turns each into the other. It says nothing of where a
 * clause is kept or who may change it (apps/web/src/server/docs/clauses.ts).
 */

/** What a clause can't be saved with: its images and footnotes belong to their document, and a suggestion is only proposed. */
export type ClauseBlocker = "images" | "footnotes" | "suggestions";

/** What keeps this text from being saved as a clause, in the order they're said. Empty when it can be. */
export function clauseBlockers(blocks: readonly DocJSON[]): ClauseBlocker[] {
  const found = new Set<ClauseBlocker>();
  const marks: readonly string[] = SUGGESTION_MARKS;
  const visit = (node: DocJSON) => {
    if (node.type === IMAGE) found.add("images");
    if (node.type === FOOTNOTE) found.add("footnotes");
    if (node.marks?.some((m) => marks.includes(m.type))) found.add("suggestions");
    node.content?.forEach(visit);
  };
  blocks.forEach(visit);
  return (["images", "footnotes", "suggestions"] as const).filter((b) => found.has(b));
}

/** What a clause's text may be made of: everything a document holds but what belongs to it alone (doc-schema.test.ts lists both). */
export const CLAUSE_NODES: ReadonlySet<string> = new Set([
  "blockquote",
  "bulletList",
  "codeBlock",
  "hardBreak",
  "heading",
  "horizontalRule",
  "listItem",
  MERGE_FIELD,
  "orderedList",
  "paragraph",
  "table",
  "tableCell",
  "tableHeader",
  "tableRow",
  "taskItem",
  "taskList",
  "text",
]);
export const CLAUSE_MARKS: ReadonlySet<string> = new Set([
  "bold",
  "code",
  "highlight",
  "italic",
  "link",
  "strike",
  "subscript",
  "superscript",
  "textStyle",
  "underline",
]);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether this, as a browser sent it, is a clause's text: nodes and marks a document knows, so any document can take it. */
export function isClauseText(blocks: unknown): blocks is DocJSON[] {
  const node = (n: unknown): boolean =>
    isRecord(n) &&
    CLAUSE_NODES.has(String(n.type)) &&
    (n.type !== "text" || (typeof n.text === "string" && n.text !== "")) &&
    (n.attrs === undefined || isRecord(n.attrs)) &&
    (n.marks === undefined || (Array.isArray(n.marks) && n.marks.every((m) => isRecord(m) && CLAUSE_MARKS.has(String(m.type))))) &&
    (n.content === undefined || (Array.isArray(n.content) && n.content.every(node)));
  return Array.isArray(blocks) && blocks.length > 0 && blocks.every((b) => node(b) && b.type !== "text" && b.type !== "hardBreak" && b.type !== MERGE_FIELD);
}

/** Whether a block has anything to keep: an empty paragraph at either end of a clause is only where the selection stopped. */
const hasText = (node: DocJSON): boolean => node.type === "table" || inlineText(node).trim() !== "";

/** Text beside text with the same marks as one piece, which is how both editors keep it. */
const join = <Node extends DocJSON | PMNode>(nodes: Node[]): Node[] => {
  const out: Node[] = [];
  for (const node of nodes) {
    const last = out[out.length - 1];
    if (node.type === "text" && last?.type === "text" && JSON.stringify(last.marks ?? []) === JSON.stringify(node.marks ?? []))
      out[out.length - 1] = { ...last, text: (last.text ?? "") + (node.text ?? "") };
    else out.push(node);
  }
  return out;
};

/**
 * What's selected in a document, as a clause keeps it in Docs' own form: page breaks and tables of contents left
 * out (they're the document's), a chip as its text (a clause names no one person or day), and no empty paragraph at
 * either end. Saving it is somebody's own act, so what Spector wrote is no longer marked. A list starts its numbers again, whatever number it had where it was: where the clause goes in decides.
 */
export function clauseFromDocs(blocks: readonly DocJSON[]): DocJSON[] {
  const tidy = (node: DocJSON): DocJSON[] => {
    if (node.type === "pageBreak" || node.type === TABLE_OF_CONTENTS) return [];
    if (node.type === "mention") {
      const text = inlineText(node);
      return text ? [{ type: "text", text, ...(node.marks?.length ? { marks: node.marks } : {}) }] : [];
    }
    return [node.content ? { ...node, content: join(node.content.flatMap(tidy)) } : node];
  };
  const kept = blocks.map(withoutDrafted).flatMap(tidy);
  while (kept.length && !hasText(kept[0]!)) kept.shift();
  while (kept.length && !hasText(kept[kept.length - 1]!)) kept.pop();
  const seen = new Set<string>();
  return kept.map((node) => {
    if (node.type !== "orderedList") return node;
    const scheme = String(node.attrs?.scheme ?? "decimal");
    if (seen.has(scheme)) return node;
    seen.add(scheme);
    return { ...node, attrs: { ...node.attrs, start: null, continues: false } };
  });
}

/** A name or number shorter than this is as likely to be another word. */
const MIN_NAME = 3;
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Characters a document types in more than one way: its apostrophes and quotes curl, and its hyphens may not break. */
const ALIKE = ["'’‘ʼ", '"“”', "-‐‑‒–"];

/** A pattern for a name as a document may have typed it: any space for a space, any apostrophe for one, and "Orr, Inc" for "Orr Inc.". */
function asTyped(name: string): string {
  const letters = [...name.replace(/\.$/, "").replace(/[\s,]+/g, " ")].map((char) => {
    if (char === " ") return "(?:,\\s*|\\s+)";
    const alike = ALIKE.find((set) => set.includes(char));
    return alike ? `[${alike}]` : escaped(char);
  });
  return letters.join("") + (name.endsWith(".") ? "\\.?" : "");
}

/**
 * The clause with each of these names replaced by its merge field wherever it stands as words of its own: a clause
 * everybody in the firm can read shouldn't name the client it was written for. Capitals don't matter, but a name of
 * one word isn't found in the same word in small letters: a matter called "Lease" isn't every lease. A number isn't
 * found inside a figure. `found`: the fields put in, in the order given. A name whose letters are formatted apart is
 * left as it is.
 */
export function namesToFields(blocks: readonly DocJSON[], names: readonly { key: string; name: string }[]): { blocks: DocJSON[]; found: string[] } {
  const found = new Set<string>();
  const replace = (key: string, name: string) => {
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}$€£]|\\p{N}[.,])${asTyped(name)}(?![\\p{L}\\p{N}%]|[.,]\\p{N})`, "giu");
    const oneWord = !/\s/.test(name) && name !== name.toLowerCase();
    const visit = (node: DocJSON): DocJSON[] => {
      if (node.type === "codeBlock") return [node];
      if (node.type !== "text") return [node.content ? { ...node, content: node.content.flatMap(visit) } : node];
      const text = node.text ?? "";
      const marks = node.marks?.length ? { marks: node.marks } : {};
      const out: DocJSON[] = [];
      let from = 0;
      for (const { index, 0: match } of text.matchAll(pattern)) {
        if (oneWord && match === match.toLowerCase()) continue;
        if (index > from) out.push({ type: "text", text: text.slice(from, index), ...marks });
        out.push({ type: MERGE_FIELD, attrs: { key }, ...marks });
        found.add(key);
        from = index + match.length;
      }
      if (from === 0) return [node];
      if (from < text.length) out.push({ type: "text", text: text.slice(from), ...marks });
      return out;
    };
    return visit;
  };
  // The longest first, so "Bellhaven Capital" isn't read as "Bellhaven" and a word.
  const next = names
    .map((n) => ({ key: n.key, name: n.name.trim() }))
    .filter((n) => n.name.length >= MIN_NAME)
    .sort((a, b) => b.name.length - a.name.length)
    .reduce((left, n) => left.flatMap(replace(n.key, n.name)), [...blocks]);
  return { blocks: next, found: [...new Set(names.map((n) => n.key))].filter((key) => found.has(key)) };
}

/** One line of a clause as a preview shows it. */
export interface ClauseLine {
  kind: "text" | "heading" | "row";
  /** Its number or bullet, as the document would draw it. */
  label: string | null;
  /** How deep it is in its lists. */
  depth: number;
  text: string;
}

/** A clause line by line, its numbers as a document would number them: what the library shows before it's put in. */
export function clauseLines(blocks: readonly DocJSON[]): ClauseLine[] {
  const labels = new Map(numberDocument({ type: "doc", content: [...blocks] }).map(({ at, label }) => [at, label]));
  const lines: ClauseLine[] = [];
  const visit = (node: DocJSON, depth: number, label: string | null) => {
    if (TEXT_BLOCK_TYPES.has(node.type ?? "")) {
      const text = inlineText(node);
      if (text.trim() || label) lines.push({ kind: node.type === "heading" ? "heading" : "text", label: label ?? labels.get(node) ?? null, depth, text });
    } else if (node.type === "tableRow") {
      lines.push({ kind: "row", label: null, depth, text: (node.content ?? []).map((cell) => bodyText(cell).replace(/\n+/g, " ")).join(" | ") });
    } else if (node.type === "listItem" || node.type === "taskItem") {
      const mark = labels.get(node) ?? (node.type === "taskItem" ? (node.attrs?.checked ? "☑" : "☐") : "•");
      (node.content ?? []).forEach((child, i) => visit(child, depth, i === 0 ? mark : null));
    } else {
      const inner = node.type === "orderedList" || node.type === "bulletList" || node.type === "taskList" ? depth + 1 : depth;
      (node.content ?? []).forEach((child) => visit(child, inner, null));
    }
  };
  blocks.forEach((block) => visit(block, 0, null));
  return lines;
}

const KEPT_MARKS = new Set(["bold", "italic", "underline"]);

/** An empty list item, table cell or document still needs a paragraph in it. */
const orParagraph = (nodes: PMNode[]): PMNode[] => (nodes.length ? nodes : [{ type: "paragraph" }]);

function inlineForAgreements(nodes: readonly DocJSON[] | undefined): PMNode[] {
  const out: PMNode[] = [];
  for (const node of nodes ?? []) {
    if (node.type === "hardBreak") {
      out.push({ type: "hardBreak" });
      continue;
    }
    if (node.type === MERGE_FIELD) {
      const key = String(node.attrs?.key ?? "");
      if (MERGE_FIELD_KEY.test(key)) out.push({ type: "agreementVariable", attrs: { key } });
      continue;
    }
    const text = inlineText(node);
    if (!text) continue;
    const marks: PMMark[] = (node.marks ?? []).filter((m) => KEPT_MARKS.has(m.type)).map((m) => ({ type: m.type }));
    const last = out[out.length - 1];
    if (last?.type === "text" && JSON.stringify(last.marks ?? []) === JSON.stringify(marks)) last.text = (last.text ?? "") + text;
    else out.push(marks.length ? { type: "text", text, marks } : { type: "text", text });
  }
  return out;
}

const paragraph = (content: PMNode[]): PMNode => (content.length ? { type: "paragraph", content } : { type: "paragraph" });

/** A code block's lines, broken as a paragraph breaks them. */
const lines = (text: string): PMNode[] =>
  text.split("\n").flatMap((line, i): PMNode[] => [...(i ? [{ type: "hardBreak" }] : []), ...(line ? [{ type: "text", text: line }] : [])]);

/**
 * A clause written in Docs, as Agreements holds it. Its words, headings, lists, bold, italic and underline stay, and
 * a merge field is the same variable there. A list starts at the number the document gave it: an agreement's list has
 * no "goes on from the one before". A table becomes a paragraph a row, a checklist a bulleted list, and a
 * quote its own paragraphs; numbering schemes, alignment, colors, fonts, links and rules aren't an agreement's.
 */
export function clauseForAgreements(blocks: readonly DocJSON[]): PMDoc {
  const counts = new Map(numberDocument({ type: "doc", content: [...blocks] }).map(({ at, count }) => [at, count]));
  const convert = (node: DocJSON): PMNode[] => {
    switch (node.type) {
      case "paragraph":
        return [paragraph(inlineForAgreements(node.content))];
      case "heading": {
        const level = Math.min(3, Math.max(1, Math.trunc(Number(node.attrs?.level)) || 1));
        const content = inlineForAgreements(node.content);
        return [{ type: "heading", attrs: { level }, ...(content.length ? { content } : {}) }];
      }
      case "codeBlock":
        return [paragraph(lines((node.content ?? []).map(inlineText).join("")))];
      case "blockquote":
        return (node.content ?? []).flatMap(convert);
      case "bulletList":
      case "taskList":
      case "orderedList": {
        const items = (node.content ?? []).map((item): PMNode => {
          const inside = (item.content ?? []).flatMap(convert);
          // An agreement's list item starts with a paragraph, as Docs' does.
          return { type: "listItem", content: inside[0]?.type === "paragraph" ? inside : [{ type: "paragraph" }, ...inside] };
        });
        if (!items.length) return [];
        return [
          node.type === "orderedList"
            ? { type: "orderedList", attrs: { start: counts.get(node.content![0]!) ?? 1 }, content: items }
            : { type: "bulletList", content: items },
        ];
      }
      case "table":
        return (node.content ?? []).flatMap((tableRow) => {
          const cells = (tableRow.content ?? [])
            .map((cell) => between((cell.content ?? []).flatMap(convert).flatMap(lineOf), " "))
            .filter((cell) => cell.length > 0);
          return cells.length ? [paragraph(join(between(cells, " | ")))] : [];
        });
      default:
        return [];
    }
  };
  return { type: "doc", content: orParagraph(blocks.flatMap(convert)) };
}

/** What each paragraph in a cell says, however deep it is, its line breaks as spaces. */
const lineOf = (node: PMNode): PMNode[][] =>
  node.type === "paragraph" || node.type === "heading"
    ? node.content
      ? [node.content.map((n) => (n.type === "hardBreak" ? { type: "text", text: " " } : n))]
      : []
    : (node.content ?? []).flatMap(lineOf);

/** Runs of text one after the other, with something between them. */
const between = (parts: PMNode[][], text: string): PMNode[] => parts.flatMap((part, i): PMNode[] => [...(i ? [{ type: "text", text }] : []), ...part]);

const isKind = (kind: unknown): kind is FieldKind => typeof kind === "string" && (FIELD_KINDS as readonly string[]).includes(kind);

/** What a signing field reads as in a document, which nobody signs: "[Client signature]", or its own label. */
function fieldText(node: PMNode): string {
  const label = typeof node.attrs?.label === "string" ? node.attrs.label.trim() : "";
  if (label) return `[${label}]`;
  const kind = isKind(node.attrs?.kind) ? FIELD_INFO[node.attrs.kind].label : "Field";
  const role = typeof node.attrs?.role === "string" ? roleLabel(node.attrs.role) : "";
  return role ? `[${role} ${kind.toLowerCase()}]` : `[${kind}]`;
}

/** A fee table as a document's own table: words, with nothing left to work out, and its variables as merge fields. */
function feeTableForDocs(node: PMNode): DocJSON {
  const line = (type: "tableHeader" | "tableCell", cells: string[]): DocJSON => ({
    type: "tableRow",
    content: cells.map((text) => {
      const words = feeWords(text).map((w): DocJSON => ("key" in w ? { type: MERGE_FIELD, attrs: { key: w.key } } : { type: "text", text: w.text }));
      return { type, content: [{ type: "paragraph", ...(words.length ? { content: words } : {}) }] };
    }),
  });
  const rows = feeRowsOf(node);
  const { cents, hourly } = feeTotal(rows);
  return {
    type: "table",
    content: [
      line("tableHeader", ["Service", "Price", "Amount"]),
      ...rows.map((r) => line("tableCell", [r.detail ? `${r.service} (${r.detail})` : r.service, feePrice(r), feeAmountText(r)])),
      ...(cents === null ? [] : [line("tableCell", [hourly ? `Total. ${HOURLY_NOTE}` : "Total", "", formatMoney(cents)])]),
    ],
  };
}

/**
 * An agreement's clause as a document holds it, for one that was never saved from Docs: the same words and shape, a
 * variable as the merge field of its name, a signing field as its name in brackets, and a fee table as a plain one.
 */
export function clauseForDocs(doc: PMDoc): DocJSON[] {
  const convert = (node: PMNode): DocJSON => {
    if (node.type === "agreementVariable") return { type: MERGE_FIELD, attrs: { key: String(node.attrs?.key ?? "") } };
    if (node.type === "agreementField") return { type: "text", text: fieldText(node), ...(node.marks?.length ? { marks: node.marks } : {}) };
    if (node.type === "text") return node;
    if (node.type === FEE_TABLE) return feeTableForDocs(node);
    const content = node.content ? join(node.content.map(convert)) : undefined;
    if (node.type === "orderedList") {
      const start = Number(node.attrs?.start);
      return { type: "orderedList", ...(start > 1 ? { attrs: { start } } : {}), content: content ?? [] };
    }
    return { type: node.type, ...(node.type === "heading" ? { attrs: { level: Number(node.attrs?.level) || 2 } } : {}), ...(content?.length ? { content } : {}) };
  };
  return doc.content.map(convert);
}
