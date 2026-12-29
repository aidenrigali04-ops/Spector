import type { DocJSON } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { Fragment, type Node as PMNode, type ResolvedPos } from "@tiptap/pm/model";
import { Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { PAGE_BREAK_INSERTED } from "./extensions/page-break";

/*
 * A clause into a document, and out of one (Slice 6b). What goes in is whole blocks after the one the caret is in,
 * never into the middle of a sentence, and its lists go on from the list they land after. What comes out is what's
 * selected, as blocks that stand on their own.
 */

const LISTS = new Set(["orderedList", "bulletList", "taskList"]);
export const ITEMS = new Set(["listItem", "taskItem"]);
/** What holds blocks of its own: a clause goes in here, not into an item or a quote. */
export const HOLDS_BLOCKS = new Set(["doc", "tableCell", "tableHeader"]);

const schemeOf = (list: PMNode) => (list.attrs.scheme as string | null) ?? "decimal";
const sameList = (a: PMNode, b: PMNode) => a.type === b.type && (a.type.name !== "orderedList" || schemeOf(a) === schemeOf(b));

export interface Spot {
  from: number;
  to: number;
  content: Fragment;
  /** The clause ends the document or its cell, on a block a caret can't go after. */
  needsLine: boolean;
}

/** Puts blocks in, the caret at their end, and says where they are. */
export function putIn(state: EditorState, { from, to, content, needsLine }: Spot): { tr: Transaction; from: number; to: number } {
  const tr = state.tr.replaceWith(from, to, content);
  const end = from + content.size;
  if (needsLine) {
    tr.insert(end, state.schema.nodes.paragraph!.create());
    tr.setSelection(TextSelection.create(tr.doc, end + 1));
  } else tr.setSelection(Selection.near(tr.doc.resolve(end), -1));
  // The caret is followed once the pages are laid out, as after a page break. Only the desk scrolls.
  tr.setMeta(PAGE_BREAK_INSERTED, true);
  return { tr, from, to: end };
}

/** Where the clause goes: the next items of the list the caret is in when it's one list of the same kind, else after the block. */
function spotFor($to: ResolvedPos, nodes: PMNode[]): Spot | null {
  const only = nodes.length === 1 && LISTS.has(nodes[0]!.type.name) ? nodes[0]! : null;
  if (only) {
    // The outermost list the caret is in: the clause's items are first-level ones, and stay so.
    for (let depth = 1; depth < $to.depth; depth++) {
      const list = $to.node(depth);
      if (!LISTS.has(list.type.name)) continue;
      if (!sameList(list, only)) break;
      const end = $to.after(depth + 1);
      // An item with nothing in it yet is where someone means to put it, as an empty line is.
      const item = $to.node(depth + 1);
      const blank = item.childCount === 1 && item.firstChild!.isTextblock && item.firstChild!.content.size === 0;
      return { from: blank ? $to.before(depth + 1) : end, to: end, content: only.content, needsLine: false };
    }
  }
  for (let depth = $to.depth; depth >= 0; depth--) {
    const holder = $to.node(depth);
    if (!HOLDS_BLOCKS.has(holder.type.name)) continue;
    const inside = $to.depth > depth ? $to.node(depth + 1) : null;
    const index = inside ? $to.index(depth) : $to.index(depth) - 1;
    // An empty line is where someone means to put it.
    const blank = inside?.type.name === "paragraph" && inside.content.size === 0;
    const before = blank ? (index > 0 ? holder.child(index - 1) : null) : index >= 0 ? holder.child(index) : null;
    const first = nodes[0]!;
    const goesOn = before !== null && first.type.name === "orderedList" && before.type === first.type && sameList(before, first);
    const content = Fragment.from([
      goesOn ? first.type.create({ ...first.attrs, start: null, continues: true }, first.content, first.marks) : first,
      ...nodes.slice(1),
    ]);
    const end = inside ? $to.after(depth + 1) : $to.pos;
    if (!holder.canReplace(blank ? index : index + 1, index + 1, content)) continue;
    const last = nodes[nodes.length - 1]!;
    return {
      from: blank ? $to.before(depth + 1) : end,
      to: end,
      content,
      needsLine: index + 1 >= holder.childCount && (last.isAtom || last.type.name === "table"),
    };
  }
  return null;
}

/** These blocks as the editor's own; null when this build can't hold one of them. */
export function nodesOf(state: EditorState, blocks: readonly DocJSON[]): PMNode[] | null {
  try {
    return blocks.map((block) => {
      const node = state.schema.nodeFromJSON(block);
      node.check();
      return node;
    });
  } catch {
    return null;
  }
}

/** The edit that puts these blocks in after the block at `at`, and where they are in it; null when they can't go there. */
export function clauseEdit(state: EditorState, blocks: readonly DocJSON[], at: number = state.selection.to): { tr: Transaction; from: number; to: number } | null {
  const nodes = nodesOf(state, blocks);
  const spot = nodes?.length ? spotFor(state.doc.resolve(Math.min(at, state.doc.content.size)), nodes) : null;
  return spot && putIn(state, spot);
}

/**
 * Puts a clause's blocks in after the block the caret is in, the caret at their end: one undo step, and one suggestion
 * while suggesting. False when this document can't hold them (a clause from a newer build).
 */
export function insertClause(editor: Editor, blocks: readonly DocJSON[]): boolean {
  const edit = editor.isEditable ? clauseEdit(editor.state, blocks) : null;
  if (!edit) return false;
  editor.view.dispatch(edit.tr);
  return true;
}

/** Whether a clause has somewhere to go: not from a picture's or a header's own selection. */
export const canInsertClause = (state: EditorState): boolean => spotFor(state.selection.$to, [state.schema.nodes.paragraph!.create()]) !== null;

/**
 * What's selected, less the ends that only touch it: a triple click takes in the start of the next paragraph, and a
 * drag can start at the end of the one before.
 */
function edges(state: EditorState): { $from: ResolvedPos; $to: ResolvedPos } {
  let { $from, $to } = state.selection;
  if ($to.parentOffset === 0 && $to.parent.isTextblock && !$from.sameParent($to)) {
    const back = Selection.findFrom(state.doc.resolve($to.before()), -1, true);
    if (back && back.to > $from.pos) $to = back.$to;
  }
  if ($from.parent.isTextblock && $from.parent.content.size > 0 && $from.parentOffset === $from.parent.content.size && !$from.sameParent($to)) {
    const on = Selection.findFrom(state.doc.resolve($from.after()), 1, true);
    if (on && on.from < $to.pos) $from = on.$from;
  }
  return { $from, $to };
}

/**
 * What's selected, as blocks: a list or a table with the items or rows chosen, a paragraph with the words chosen. In
 * one cell or one level of a list, only what's in it. Empty when nothing is, or when it can't stand on its own.
 */
export function selectedBlocks(state: EditorState): DocJSON[] {
  const { selection } = state;
  if (selection.empty) return [];
  if (selection instanceof CellSelection) {
    const table = selection.$anchorCell.node(-1);
    const { content } = selection.content();
    const rows = content.firstChild?.type.name === "table" ? content.firstChild.content : content;
    return valid([table.type.create(table.attrs, rows)]);
  }
  const { $from, $to } = edges(state);
  // The innermost thing that holds blocks, or the innermost list, both ends are in.
  let depth = $from.sharedDepth($to.pos);
  while (depth > 0 && !HOLDS_BLOCKS.has($from.node(depth).type.name) && !LISTS.has($from.node(depth).type.name)) depth--;
  const holder = $from.node(depth);
  const start = $from.start(depth);
  let from = $from.pos;
  // Part of an item that starts below its own first line would be an item without one: the whole item is taken.
  for (let d = depth + 1; d <= $from.depth; d++) {
    if (!ITEMS.has($from.node(d).type.name) || $from.index(d) === 0) continue;
    from = $from.before(d);
    break;
  }
  const cut = holder.content.cut(from - start, $to.pos - start);
  if (!LISTS.has(holder.type.name)) return valid(asBlocks(cut, state));
  // A few words of one item are a paragraph; the whole of it is an item. A nested list is numbered as the list it's in.
  const words = $from.sameParent($to) && ($from.parentOffset > 0 || $to.parentOffset < $to.parent.content.size);
  if (words) return valid([$from.parent.cut($from.parentOffset, $to.parentOffset)]);
  let root = depth;
  for (let d = depth - 2; d > 0 && $from.node(d).type === holder.type; d -= 2) root = d;
  const attrs = holder.type.name === "orderedList" ? { ...holder.attrs, scheme: $from.node(root).attrs.scheme as unknown } : holder.attrs;
  return valid([holder.type.create(attrs, cut)]);
}

/** A picture or a chip selected on its own is a paragraph with it in. */
const asBlocks = (content: Fragment, state: EditorState): PMNode[] => {
  const nodes: PMNode[] = [];
  content.forEach((node) => nodes.push(node));
  return nodes.every((node) => node.isInline) ? [state.schema.nodes.paragraph!.create(null, content)] : nodes;
};

function valid(nodes: PMNode[]): DocJSON[] {
  try {
    for (const node of nodes) node.check();
  } catch {
    return [];
  }
  return nodes.map((node) => node.toJSON() as DocJSON);
}
