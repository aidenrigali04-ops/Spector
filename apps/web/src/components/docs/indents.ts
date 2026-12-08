import { indentInches, type Indents } from "@spector/core/docs";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";

/*
 * Reading a paragraph's indents from the editor, for the Indent extension and the ruler alike. Types
 * only from Tiptap, so the ruler can come with the page rather than wait for the editor's code.
 */

/** The blocks that carry indents. */
export const INDENT_BLOCKS = ["paragraph", "heading"];
/** List items: their paragraphs move with the list. */
export const LIST_ITEMS = new Set(["listItem", "taskItem"]);

/** A paragraph's indents, as stored. */
export function indentsOf(attrs: Record<string, unknown>): Indents {
  return {
    left: indentInches(attrs.indentLeft),
    firstLine: indentInches(attrs.indentFirstLine, true),
    right: indentInches(attrs.indentRight),
  };
}

/** The paragraphs and headings in the selection that indent on their own (not a list item's). */
export function indentableBlocks(
  state: EditorState,
  types: readonly string[] = INDENT_BLOCKS,
): { node: ProseMirrorNode; pos: number }[] {
  const found: { node: ProseMirrorNode; pos: number }[] = [];
  const { from, to } = state.selection;
  state.doc.nodesBetween(from, to, (node, pos, parent) => {
    if (!types.includes(node.type.name)) return true;
    if (!(parent && LIST_ITEMS.has(parent.type.name))) found.push({ node, pos });
    return false;
  });
  return found;
}
