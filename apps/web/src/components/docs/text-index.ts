import { STAND_IN, TEXT_BLOCK_TYPES } from "@spector/core/docs";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

/*
 * The text that find searches, and the way back from it to the document. Each text block (a
 * paragraph, a heading, a list item's paragraph) is one line, in document order, the lines joined by
 * "\n"; a hard break is "\n" too, and any other inline node (a chip) one stand-in character. So every
 * character of a line is one position in its block, and a place in a line is a place in the document
 * by addition. searchText searches line by line, a chip ending a line too, so a match never crosses
 * from one block into the next, as in Google Docs, and never takes in a chip. The outline points at its headings by the same blocks.
 */

export interface IndexedBlock {
  /** Where the block's line starts and ends in the text. */
  start: number;
  end: number;
  /** Where the block's content starts in the document. */
  pos: number;
}

export interface TextIndex {
  text: string;
  /** Every text block, in order. */
  blocks: readonly IndexedBlock[];
}

const made = new WeakMap<ProseMirrorNode, TextIndex>();

/** The document's text, line by line. A document is read once: the same one answers from memory. */
export function textIndex(doc: ProseMirrorNode): TextIndex {
  const known = made.get(doc);
  if (known) return known;
  const parts: string[] = [];
  const blocks: IndexedBlock[] = [];
  let length = 0;
  doc.descendants((node, pos) => {
    if (!TEXT_BLOCK_TYPES.has(node.type.name)) return true;
    if (blocks.length) {
      parts.push("\n");
      length += 1;
    }
    let line = "";
    node.forEach((child) => {
      if (child.isText) line += child.text ?? "";
      else if (child.type.name === "hardBreak") line += "\n";
      else line += STAND_IN.repeat(child.nodeSize);
    });
    blocks.push({ start: length, end: length + line.length, pos: pos + 1 });
    parts.push(line);
    length += line.length;
    return false;
  });
  const index = { text: parts.join(""), blocks };
  made.set(doc, index);
  return index;
}

/** The last block whose `key` is at or before `value`. */
function lastAtOrBefore(
  blocks: readonly IndexedBlock[],
  key: "start" | "pos",
  value: number,
): IndexedBlock | null {
  let low = 0;
  let high = blocks.length - 1;
  let found: IndexedBlock | null = null;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const block = blocks[mid]!;
    if (block[key] <= value) {
      found = block;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found;
}

/** A range of the text as document positions; null when it isn't within one block's line. */
export function toDocRange(
  index: TextIndex,
  from: number,
  to: number,
): { from: number; to: number } | null {
  const block = lastAtOrBefore(index.blocks, "start", from);
  if (!block || to < from || to > block.end) return null;
  return { from: block.pos + (from - block.start), to: block.pos + (to - block.start) };
}

/** Where a document position is in the text; null when it isn't inside a text block. */
export function toTextOffset(index: TextIndex, pos: number): number | null {
  const block = lastAtOrBefore(index.blocks, "pos", pos);
  if (!block || pos > block.pos + (block.end - block.start)) return null;
  return block.start + (pos - block.pos);
}

/**
 * Where a place in the text is in the document, in whichever block's line it falls (a "\n" between two
 * blocks is the end of the first); null for a text with no blocks.
 */
export function toDocPos(index: TextIndex, offset: number): number | null {
  const block = lastAtOrBefore(index.blocks, "start", offset) ?? index.blocks[0];
  if (!block) return null;
  return block.pos + Math.max(0, Math.min(offset - block.start, block.end - block.start));
}
