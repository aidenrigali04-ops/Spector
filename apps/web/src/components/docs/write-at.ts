import { newSuggestionId, NEEDED, writtenContent, type DocJSON, type WrittenBlock, type WrittenPlace } from "@spector/core/docs";
import { transformToSuggestionTransaction } from "@handlewithcare/prosemirror-suggest-changes";
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Mark, Node as PMNode } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import { clauseEdit } from "./clauses";
import { labelsOf } from "./extensions/numbering";
import { asItIs, isSuggesting } from "./extensions/suggestions";
import { textIndex } from "./text-index";

/*
 * New text at one place in the document (Slice 8, Task 39), on the editor's side: which block it goes after, as the
 * server counts them, how it looks there, the numbers it will have, and putting it in as a suggestion.
 */

/** The text block at `at`, by its place among them all, as packages/core/src/docs/passages.ts counts them; null before the first. */
export function blockAt(doc: PMNode, at: number): number | null {
  const index = textIndex(doc).blocks.findLastIndex((b) => b.pos <= at);
  return index < 0 ? null : index;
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

/** The new text as blocks for that place, its paragraphs looking like the ones before it. */
export function contentAt(doc: PMNode, at: number, blocks: readonly WrittenBlock[]): DocJSON[] {
  const { style, attrs } = looksAt(doc, at);
  const mark = style?.toJSON() as NonNullable<DocJSON["marks"]>[number] | undefined;
  const dress = (node: DocJSON): DocJSON => {
    if (node.type === "heading") return node;
    if (node.type === "text") return mark ? { ...node, marks: [mark] } : node;
    return { ...node, ...(node.type === "paragraph" ? { attrs } : {}), ...(node.content ? { content: node.content.map(dress) } : {}) };
  };
  return writtenContent(blocks, placeAt(doc, at)).map(dress);
}

/** The number each block will have there ("9."), and null where it has none. */
export function labelsAt(state: EditorState, at: number, blocks: readonly WrittenBlock[]): (string | null)[] {
  const edit = clauseEdit(state, contentAt(state.doc, at, blocks), at);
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
  const edit = clauseEdit(state, contentAt(state.doc, at, blocks), at);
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
