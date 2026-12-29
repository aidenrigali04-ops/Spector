import type { DocJSON } from "./build";
import { STAND_IN } from "./find";
import { FOOTNOTE } from "./footnotes";
import { changeOf, type DocPassageRun } from "./passages";
import { inlineText, TEXT_BLOCK_TYPES } from "./text";

/*
 * A document's text blocks as lines, for what reads or changes part of one (rewrite.ts, proofread.ts): each character of
 * a line is one position in its block, as the browser has it (components/docs/text-index.ts). Not exported from the
 * package: these are its own parts.
 */

export const sizeOf = (node: DocJSON): number =>
  typeof node.text === "string" ? node.text.length : node.type === FOOTNOTE || node.content ? 2 + (node.content ?? []).reduce((n, c) => n + sizeOf(c), 0) : 1;

export const marked = (node: DocJSON, ...types: string[]): boolean => Boolean(node.marks?.some((m) => types.includes(m.type)));
/** Suggested in or out, or in another format: a suggestion on it would take that one's place. */
export const suggested = (node: DocJSON): boolean => marked(node, "insertion", "deletion", "modification");

export const readsAs = (node: DocJSON): string => (node.type === FOOTNOTE ? "a footnote" : node.type === "hardBreak" ? "a line break" : inlineText(node) || "an image");

export interface TextBlock {
  block: DocJSON;
  /** It, or what it's in, is suggested in or out whole. */
  change: DocPassageRun["change"];
  /** In a block quotation. */
  quoted: boolean;
}

/** Every text block, in order. */
export function textBlocks(content: DocJSON): TextBlock[] {
  const out: TextBlock[] = [];
  const walk = (node: DocJSON, outer: DocPassageRun["change"], quoted: boolean) => {
    const change = changeOf(node, outer);
    if (TEXT_BLOCK_TYPES.has(node.type ?? "")) out.push({ block: node, change, quoted });
    else for (const child of node.content ?? []) walk(child, change, quoted || node.type === "blockquote");
  };
  walk(content, undefined, false);
  return out;
}

/** What isn't text, as many characters as it takes: a block's line as the browser has it (text-index.ts). */
export const standsFor = (node: DocJSON, size: number): string => (node.type === "hardBreak" ? "\n" : STAND_IN.repeat(size));
