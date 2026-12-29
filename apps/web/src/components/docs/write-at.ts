import { newSuggestionId, NEEDED, writtenClauses, writtenContent, type DocJSON, type WrittenBlock, type WrittenPlace } from "@spector/core/docs";
import { transformToSuggestionTransaction } from "@handlewithcare/prosemirror-suggest-changes";
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, type Mark, type Node as PMNode, type ResolvedPos } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { clauseEdit, HOLDS_BLOCKS, ITEMS, nodesOf, putIn } from "./clauses";
import { labelsOf } from "./extensions/numbering";
import { asItIs, isSuggesting } from "./extensions/suggestions";
import type { Spot } from "./rewrite-selection";
import { textIndex, type TextIndex } from "./text-index";

/*
 * New text at one place in the document (Slice 8, Task 39), on the editor's side: which block it goes after, as the
 * server counts them, how it looks there, the numbers it will have, and putting it in as a suggestion.
 */

/** The text block at `at`, by its place among them all, as packages/core/src/docs/passages.ts counts them; null before the first. */
export function blockAt(doc: PMNode, at: number): number | null {
  const index = textIndex(doc).blocks.findLastIndex((b) => b.pos <= at);
  return index < 0 ? null : index;
}

/** Whether the whole text was put in anew: someone's newer save, an older version brought back. */
function putInAnew({ docs, mapping }: Transaction): boolean {
  let whole = false;
  mapping.maps.forEach((map, i) => map.forEach((from, to) => void (whole ||= from === 0 && to === docs[i]!.content.size)));
  return whole;
}

const linesOf = (index: TextIndex) => index.blocks.map((b) => index.text.slice(b.start, b.end));

/**
 * Where these stretches, each of one paragraph, are after a change. When the whole text was put in anew they're found
 * again by their paragraph's words, nearest first; one whose paragraph changed is nowhere.
 */
export function carriedSpots(tr: Transaction, spots: readonly Spot[]): Spot[] {
  if (!putInAnew(tr)) return spots.map((s) => ({ from: tr.mapping.map(s.from, 1), to: tr.mapping.map(s.to, -1) }));
  const [was, now] = [textIndex(tr.before), textIndex(tr.doc)];
  const [old, next] = [linesOf(was), linesOf(now)];
  return spots.map(({ from, to }) => {
    const i = was.blocks.findLastIndex((b) => b.pos <= from);
    const around = (k: number) => Number(next[k - 1] === old[i - 1]) + Number(next[k + 1] === old[i + 1]);
    const k = next.flatMap((line, n) => (i >= 0 && line === old[i] ? [n] : [])).sort((a, b) => around(b) - around(a) || Math.abs(a - i) - Math.abs(b - i))[0];
    if (k === undefined) return { from: 0, to: 0 };
    const moved = now.blocks[k]!.pos - was.blocks[i]!.pos;
    return { from: from + moved, to: to + moved };
  });
}

/**
 * Where `at` is after a change: carried along with the text around it. When the whole text was put in anew (someone's
 * newer save, an older version brought back) it's found again by its block's words and place, and is null when that
 * block isn't there any more.
 */
export function carried(tr: Transaction, at: number): number | null {
  const { before, doc, mapping } = tr;
  if (!putInAnew(tr)) return mapping.map(at, -1);
  const [was, now] = [textIndex(before), textIndex(doc)];
  const [old, next] = [linesOf(was), linesOf(now)];
  const i = blockAt(before, at);
  if (i === null) return next.length ? now.blocks[0]!.pos - 1 : 0;
  // A blank line is known by the lines around it, and so is one whose words were changed.
  const around = (k: number) => Number(next[k - 1] === old[i - 1]) + Number(next[k + 1] === old[i + 1]);
  const like = next.flatMap((words, k) => (words === old[i] && (words.trim() ? true : around(k) > 0) ? [k] : around(k) === 2 && i > 0 && i < old.length - 1 ? [k] : []));
  const best = like.sort((a, b) => Number(next[b] === old[i]) - Number(next[a] === old[i]) || around(b) - around(a) || Math.abs(a - i) - Math.abs(b - i))[0];
  if (best === undefined) return null;
  const block = now.blocks[best]!;
  return block.pos + Math.min(Math.max(at - was.blocks[i]!.pos, 0), block.end - block.start);
}

/** The level of the last heading before it, and the numbering of the last list: what new headings and items go on from. */
export function placeAt(doc: PMNode, at: number): WrittenPlace {
  const place: WrittenPlace = { level: 2, scheme: null };
  doc.nodesBetween(0, Math.min(at, doc.content.size), (node, _pos, parent) => {
    if (node.type.name === "heading" && node.content.size) place.level = node.attrs.level as number;
    if (node.type.name === "orderedList" && parent?.type.name !== "listItem") place.scheme = (node.attrs.scheme as string | null) ?? null;
    return !node.isTextblock;
  });
  return place;
}

/** What the paragraph it follows looks like, where that was set by hand: its font, size and color, its alignment and its spacing. */
function looksAt(doc: PMNode, at: number): { style: Mark | null; attrs: Record<string, unknown> } {
  const $at = doc.resolve(Math.min(at, doc.content.size));
  // The cell it's in, or the page: a table's small print isn't what the page's own text looks like.
  let depth = $at.depth;
  while (depth > 0 && !["tableCell", "tableHeader"].includes($at.node(depth).type.name)) depth--;
  const holder = $at.node(depth);
  let last: PMNode | null = null;
  holder.nodesBetween(0, $at.pos - $at.start(depth), (node) => {
    if (node.type.name === "paragraph" && node.textContent.trim() && !node.attrs.namedStyle) last = node;
    return !node.isTextblock && node.type.name !== "table";
  });
  const like = last as PMNode | null;
  if (!like) return { style: null, attrs: {} };
  let style: Mark | null | undefined;
  like.forEach((child) => {
    if (!child.isText) return;
    const mark = child.marks.find((m) => m.type.name === "textStyle") ?? null;
    if (style === undefined) style = mark;
    else if (style && !(mark && style.eq(mark))) style = null;
  });
  const { textAlign, lineHeight } = like.attrs;
  return { style: style ?? null, attrs: { textAlign, lineHeight } };
}

/** Blocks with the look of the text before them. */
function dressed(doc: PMNode, at: number, content: readonly DocJSON[]): DocJSON[] {
  const { style, attrs } = looksAt(doc, at);
  const mark = style?.toJSON() as NonNullable<DocJSON["marks"]>[number] | undefined;
  const dress = (node: DocJSON): DocJSON => {
    if (node.type === "heading") return node;
    if (node.type === "text") return mark ? { ...node, marks: [mark] } : node;
    return { ...node, ...(node.type === "paragraph" ? { attrs } : {}), ...(node.content ? { content: node.content.map(dress) } : {}) };
  };
  return content.map(dress);
}

/** The new text as blocks for that place, its paragraphs looking like the ones before it. */
export const contentAt = (doc: PMNode, at: number, blocks: readonly WrittenBlock[]): DocJSON[] => dressed(doc, at, writtenContent(blocks, placeAt(doc, at)));

/** The list item the place is in, the innermost one, in its own cell; null when it's in none. */
function itemDepth($at: ResolvedPos): number | null {
  for (let depth = $at.depth; depth > 0 && !HOLDS_BLOCKS.has($at.node(depth).type.name); depth--) if (ITEMS.has($at.node(depth).type.name)) return depth;
  return null;
}

/**
 * Numbers a new list on from the one before it, where the document's clauses are numbered through: a section's own
 * clauses, unless each section here starts again at 1, and any list when a later one goes on from it.
 */
function goingOn(doc: PMNode, at: number, content: DocJSON[]): DocJSON[] {
  const first = content.findIndex((b) => b.type === "orderedList");
  if (first <= 0) return content;
  const $at = doc.resolve(Math.min(at, doc.content.size));
  let depth = $at.depth;
  while (depth > 0 && !HOLDS_BLOCKS.has($at.node(depth).type.name)) depth--;
  const before: PMNode[] = [];
  const after: PMNode[] = [];
  $at.node(depth).forEach((node, offset) => {
    if (node.type.name === "orderedList") ($at.start(depth) + offset <= at ? before : after).push(node);
  });
  const through = before.length > 0 && before.slice(1).every((l) => l.attrs.continues === true);
  const goes = before.length > 0 && (after[0]?.attrs.continues === true || (through && content[first - 1]!.type !== "paragraph"));
  return goes ? content.map((b, i) => (i === first ? { ...b, attrs: { ...b.attrs, start: null, continues: true } } : b)) : content;
}

/**
 * The edit that puts new text in after the block at `at`. In a list, clauses are the next items of the nearest list
 * like them, and a section in the middle of one is the next clause of the outermost. Anything else in the middle of a
 * list goes under the item it follows. At a list's end, and everywhere else, it's whole blocks after that one.
 */
function writingEdit(state: EditorState, at: number, blocks: readonly WrittenBlock[]) {
  const { doc } = state;
  const $at = doc.resolve(Math.min(at, doc.content.size));
  const inner = itemDepth($at);
  const whole = () => clauseEdit(state, goingOn(doc, at, contentAt(doc, at, blocks)), at);
  if (inner === null) return whole();
  /** The lists it's in, the nearest first, by the depth of the item. */
  const items: number[] = [];
  for (let depth = inner; depth > 0 && ITEMS.has($at.node(depth).type.name); depth -= 2) items.push(depth);
  const middle = items.some((depth) => $at.index(depth - 1) < $at.node(depth - 1).childCount - 1);
  const sections = blocks.some((b) => b.kind === "heading");
  const clauses = sections || blocks[0]?.kind === "numbered";
  const listed = blocks.every((b) => b.kind === "numbered" || b.kind === "bullet");
  const like = (type: string) => items.filter((depth) => $at.node(depth - 1).type.name === type);

  const list = clauses ? (listed || middle ? like("orderedList").at(sections ? -1 : 0) : undefined) : blocks.every((b) => b.kind === "bullet") ? like("bulletList")[0] : undefined;
  if (list !== undefined) {
    const place = placeAt(doc, at);
    const made = clauses ? writtenClauses(blocks, place) : writtenContent(blocks, place)[0]!.content!;
    const nodes = nodesOf(state, dressed(doc, at, made));
    if (!nodes) return null;
    // An item with nothing in it yet is where someone means to put it, as an empty line is.
    const item = $at.node(list);
    const blank = item.childCount === 1 && item.firstChild!.isTextblock && item.firstChild!.content.size === 0;
    return putIn(state, { from: blank ? $at.before(list) : $at.after(list), to: $at.after(list), content: Fragment.from(nodes), needsLine: false });
  }
  // Bullets belong to the clause they follow, the last one too.
  if (sections || !(middle || blocks.every((b) => b.kind === "bullet"))) return whole();
  const nodes = nodesOf(state, contentAt(doc, at, blocks));
  if (!nodes || $at.depth <= inner) return null;
  const item = $at.node(inner);
  const index = $at.index(inner);
  const line = item.child(index);
  const content = Fragment.from(nodes);
  const blank = line.isTextblock && line.content.size === 0 && item.canReplace(index, index + 1, content);
  if (!blank && !item.canReplace(index + 1, index + 1, content)) return whole();
  return putIn(state, { from: blank ? $at.before(inner + 1) : $at.after(inner + 1), to: $at.after(inner + 1), content, needsLine: false });
}

/** The number each block will have there ("9."), and null where it has none. */
export function labelsAt(state: EditorState, at: number, blocks: readonly WrittenBlock[]): (string | null)[] {
  const edit = writingEdit(state, at, blocks);
  if (!edit) return blocks.map(() => null);
  const labels = new Map(labelsOf(edit.tr.doc).map(({ pos, kind, label }) => [kind === "item" ? pos + 1 : pos, label]));
  const out: (string | null)[] = [];
  edit.tr.doc.nodesBetween(edit.from, edit.to, (node, pos) => {
    if (!node.isTextblock) return true;
    if (pos >= edit.from) out.push(labels.get(pos) ?? null);
    return false;
  });
  return out;
}

/**
 * Puts new text in after the block at `at` as this person's suggestion, whatever mode they're in, the caret at its end:
 * one undo step. False, and nothing changed, when it can't go there.
 */
export function suggestWriting(editor: Editor, blocks: readonly WrittenBlock[], at: number): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false;
  const { state } = editor;
  const edit = writingEdit(state, at, blocks);
  if (!edit) return false;
  // While suggesting, the editor turns every edit into a suggestion itself.
  editor.view.dispatch(closeHistory(isSuggesting(state) ? edit.tr : asItIs(transformToSuggestionTransaction(edit.tr, state, () => newSuggestionId()))));
  return true;
}

/** A line of new text, its blanks apart from its words. */
export function blanksIn(text: string): { text: string; blank: boolean }[] {
  const parts: { text: string; blank: boolean }[] = [];
  let from = 0;
  for (const m of text.matchAll(NEEDED)) {
    if (m.index > from) parts.push({ text: text.slice(from, m.index), blank: false });
    parts.push({ text: m[0], blank: true });
    from = m.index + m[0].length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), blank: false });
  return parts;
}
