import { DRAFTED, DRAFT_SCHEME, draftedSection, draftTitle, type DraftOutline, type WrittenBlock } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as PMNode } from "@tiptap/pm/model";
import { nodesOf } from "./clauses";
import { draftedIn, type DraftedBlock } from "./extensions/drafted";
import { asItIs } from "./extensions/suggestions";

/*
 * A drafted document, on the editor's side (Slice 8, Task 40): each section put in at the end as it's written, then the
 * paragraphs still to be read, one after another, kept or taken out. Each is one undo step.
 */

const blankLine = (node: PMNode | null) => node?.type.name === "paragraph" && node.content.size === 0;

/**
 * Puts a section of the outline at the document's end, every paragraph in it marked unread; the first has the title over
 * it. The caret and the view stay where they are. False, and nothing changed, when it can't go in.
 */
export function putSection(editor: Editor, outline: DraftOutline, at: number, blocks: readonly WrittenBlock[]): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false;
  const { state } = editor;
  const section = outline.sections[at];
  const content = section ? draftedSection(section, blocks, outline.numbered) : [];
  const nodes = content.length ? nodesOf(state, [...(at === 0 && outline.title.trim() ? draftTitle(outline.title.trim()) : []), ...content]) : null;
  if (!nodes) return false;
  const { doc } = state;
  const last = doc.lastChild;
  // The empty line a document starts with, or ends on, is where it goes.
  const from = blankLine(last) ? doc.content.size - last!.nodeSize : doc.content.size;
  const { tr } = state;
  if (from === doc.content.size) tr.insert(from, nodes);
  else tr.replaceWith(from, doc.content.size, nodes);
  // Only where nothing else says how headings are numbered.
  if (outline.numbered && doc.attrs.headingNumbering === null) tr.setDocAttribute("headingNumbering", DRAFT_SCHEME);
  editor.view.dispatch(closeHistory(asItIs(tr)));
  return true;
}

/** The paragraph to read after the one the caret is in; the first again after the last. */
export function nextDrafted(editor: Editor): DraftedBlock | null {
  const all = draftedIn(editor.state);
  const { head } = editor.state.selection;
  return all.find((b) => b.pos > head) ?? all[0] ?? null;
}

/** The unread paragraph the caret is in. */
export function draftedHere(editor: Editor): DraftedBlock | null {
  const { head } = editor.state.selection;
  return draftedIn(editor.state).find((b) => b.pos < head && head < b.pos + b.size) ?? null;
}

/** Says these have been read: their marks go, and their words stay. */
export function keepDrafted(editor: Editor, blocks: readonly DraftedBlock[]): boolean {
  if (editor.isDestroyed || !editor.isEditable || !blocks.length) return false;
  const { tr } = editor.state;
  for (const { pos } of blocks) tr.setNodeAttribute(pos, DRAFTED, null);
  editor.view.dispatch(closeHistory(asItIs(tr)));
  return true;
}

/** Takes out what Spector wrote that nobody kept or changed. A list item or a list with something of a person's in it stays. */
export function removeDrafted(editor: Editor): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false;
  const { state } = editor;
  const starts = new Set(draftedIn(state).map((b) => b.pos));
  if (!starts.size) return false;
  const all = (node: PMNode, pos: number): boolean => {
    if (node.isTextblock) return starts.has(pos);
    let every = node.childCount > 0;
    node.forEach((child, offset) => void (every &&= all(child, pos + 1 + offset)));
    return every;
  };
  const gone: { from: number; to: number }[] = [];
  state.doc.descendants((node, pos) => {
    if (!all(node, pos)) return !node.isTextblock;
    gone.push({ from: pos, to: pos + node.nodeSize });
    return false;
  });
  const { tr } = state;
  for (const { from, to } of gone.reverse()) tr.delete(from, to);
  editor.view.dispatch(closeHistory(asItIs(tr)));
  return true;
}
