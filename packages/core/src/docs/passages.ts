import type { DocJSON } from "./build";
import { FOOTNOTE, footnoteText } from "./footnotes";
import { numberDocument } from "./numbering";
import { inlineText, TEXT_BLOCK_TYPES } from "./text";

/*
 * A document as numbered passages, for Spector to read and point back into (Slice 8): each text block (a paragraph,
 * a heading, a list item's paragraph, a table cell's) in document order, with the number the page draws beside it. A
 * passage's place is its block's place among the document's text blocks, the same places the outline and find use
 * (components/docs/text-index.ts), so an answer's link is the block itself.
 */

/** A stretch of a passage: words as they stand, or words a suggestion would add or take out. */
export interface DocPassageRun {
  text: string;
  change?: "added" | "removed";
}

export interface DocPassage {
  /** Its place among the document's text blocks, from 0. Blocks with no text have a place and no passage. */
  index: number;
  kind: "heading" | "text";
  /** The number drawn beside it ("4.2", "(a)"); null when it has none. */
  label: string | null;
  /** All its words, suggested ones included: what a link shows, and how it's found again after an edit. */
  text: string;
  runs: DocPassageRun[];
  /** The footnotes whose references are in it, in order. */
  notes: DocPassageRun[][];
  /** Where it is in a table, counted from 1: which of the document's tables, and the cell's row and column. */
  cell?: { table: number; row: number; column: number };
}

/** A passage of something that isn't a document: a message, an event, a line of a record. `label` is how it's told apart. */
export const plainPassage = (index: number, text: string, label: string | null = null): DocPassage => ({
  index,
  kind: "text",
  label,
  text,
  runs: [{ text }],
  notes: [],
});

type Change = DocPassageRun["change"];

/**
 * What a suggestion does to `node`, inside one that does `outer`: a paragraph, a list or a row can be suggested whole,
 * and its words carry no mark of their own. Words suggested in aren't in the document, whatever is suggested for them next.
 */
export const changeOf = (node: DocJSON, outer: Change): Change => {
  const has = (type: string) => node.marks?.some((m) => m.type === type) ?? false;
  if (outer === "added" || has("insertion")) return "added";
  return outer === "removed" || has("deletion") ? "removed" : undefined;
};

function runsOf(block: DocJSON, outer: Change): DocPassageRun[] {
  const runs: DocPassageRun[] = [];
  for (const child of block.content ?? []) {
    const text = inlineText(child);
    if (!text) continue;
    const change = changeOf(child, outer);
    const last = runs.at(-1);
    if (last && last.change === change) last.text += text;
    else runs.push(change ? { text, change } : { text });
  }
  return runs;
}

const spanOf = (cell: DocJSON, name: "colspan" | "rowspan"): number => Math.max(1, Number(cell.attrs?.[name]) || 1);

/** The document's passages, in order. One with neither words nor a footnote is left out. */
export function passagesOf(content: DocJSON): DocPassage[] {
  const labels = new Map<DocJSON, string>();
  for (const n of numberDocument(content)) labels.set(n.at, n.label);
  const out: DocPassage[] = [];
  let index = 0;
  let tables = 0;
  // A list item's number belongs to its first paragraph.
  let pending: string | null = null;
  const walk = (node: DocJSON, outer: Change, cell: DocPassage["cell"]): void => {
    const change = changeOf(node, outer);
    if (node.type === "table") return walkTable(node, change);
    if (!TEXT_BLOCK_TYPES.has(node.type ?? "")) {
      if (node.type === "listItem") pending = labels.get(node) ?? null;
      for (const child of node.content ?? []) walk(child, change, cell);
      if (node.type === "listItem") pending = null;
      return;
    }
    const at = index++;
    const label = labels.get(node) ?? pending;
    pending = null;
    const runs = runsOf(node, change);
    const text = runs.map((r) => r.text).join("");
    const notes = (node.content ?? []).flatMap((c) => (c.type === FOOTNOTE && footnoteText(c) ? [runsOf(c, changeOf(c, change))] : []));
    if (!text.trim() && notes.length === 0) return;
    out.push({ index: at, kind: node.type === "heading" ? "heading" : "text", label, text, runs, notes, ...(cell ? { cell } : {}) });
  };
  /** Each cell's place on the grid: an empty one is left out, and one that spans pushes the others along. */
  const walkTable = (node: DocJSON, outer: Change): void => {
    const table = ++tables;
    const taken = new Set<string>();
    (node.content ?? []).forEach((row, r) => {
      let c = 0;
      for (const cell of row.content ?? []) {
        while (taken.has(`${r}:${c}`)) c++;
        const [wide, tall] = [spanOf(cell, "colspan"), spanOf(cell, "rowspan")];
        for (let y = r; y < r + tall; y++) for (let x = c; x < c + wide; x++) taken.add(`${y}:${x}`);
        walk(cell, changeOf(row, outer), { table, row: r + 1, column: c + 1 });
        c += wide;
      }
    });
  };
  walk(content, undefined, undefined);
  return out;
}

/** What an answer keeps of a passage it rests on: enough to go there, to show it, and to find it after an edit. */
export interface PassageLink {
  index: number;
  label: string | null;
  text: string;
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Where a passage is now, among the passages of the document as it reads now: its own place when its words are still
 * there, else the nearest passage with the same words; null when they were changed or taken out.
 */
export function findPassage(passages: readonly DocPassage[], link: PassageLink): DocPassage | null {
  const words = flat(link.text);
  let found: DocPassage | null = null;
  for (const p of passages) {
    if (flat(p.text) !== words) continue;
    if (!found || Math.abs(p.index - link.index) < Math.abs(found.index - link.index)) found = p;
  }
  return found;
}
