import { clauseSection, DRAFT_ID, DRAFTED, DRAFT_SCHEME, draftedSection, draftTitle, type DocJSON, type DraftOutline, type WrittenBlock } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as PMNode } from "@tiptap/pm/model";
import { nodesOf } from "./clauses";
import { canShow, replaceDocument } from "./extensions/document";
import { draftedIn, marksAsTheyAre, type DraftedBlock } from "./extensions/drafted";
import { asItIs } from "./extensions/suggestions";

/*
 * A drafted document, on the editor's side (Slice 8, Task 40): each section put in at the end as it's written, then the
 * paragraphs still to be read, one after another, kept or taken out. Each is one undo step.
 */

const blankLine = (node: PMNode | null) => node?.type.name === "paragraph" && node.content.size === 0;

const hasHeadings = (doc: PMNode) => {
  let has = false;
  doc.descendants((node) => {
    has ||= node.type.name === "heading";
    return !has && !node.isTextblock;
  });
  return has;
};

/** What a section is: what Spector wrote for it, or a clause of the library as it's kept. */
export type Written =
  | {
      blocks: readonly WrittenBlock[];
      /** What to check in the document's title and in the section's name. */
      named?: { title: string[]; section: string[] };
    }
  | { clause: readonly DocJSON[] };

/**
 * Puts a section of the outline at the document's end, every paragraph in it marked unread and as this draft's; the
 * first one put in has the title over it. The caret and the view stay where they are. Sections are numbered only where
 * that numbers nobody else's headings. False, and nothing changed, when it can't go in.
 */
export function putSection(editor: Editor, outline: DraftOutline, at: number, written: Written, { id, first }: { id: string; first: boolean }): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false;
  const { state } = editor;
  const { doc, selection } = state;
  const section = outline.sections[at];
  if (!section) return false;
  const numbered = outline.numbered && (doc.attrs.headingNumbering !== null || !hasHeadings(doc));
  const title = first ? outline.title.trim() : "";
  const named = "clause" in written ? undefined : written.named;
  const body = "clause" in written ? clauseSection(section, written.clause, { numbered, id }) : draftedSection(section, written.blocks, { numbered, id, unsure: named?.section });
  const nodes = nodesOf(state, [...(title ? draftTitle(title, id, named?.title) : []), ...body]);
  if (!nodes?.length) return false;
  // The empty line a document starts with, or ends on, is where it goes: above it, when someone is about to type there.
  const last = doc.lastChild!;
  const start = doc.content.size - last.nodeSize;
  const { tr } = state;
  if (!blankLine(last)) tr.insert(doc.content.size, nodes);
  else if (editor.isFocused && selection.from > start) tr.insert(start, nodes);
  else tr.replaceWith(start, doc.content.size, nodes);
  if (numbered && doc.attrs.headingNumbering === null) tr.setDocAttribute("headingNumbering", DRAFT_SCHEME);
  editor.view.dispatch(closeHistory(marksAsTheyAre(asItIs(tr))));
  return true;
}

/** Whether there's nothing in the document yet, so a template can be all of it. */
export const isBlank = (editor: Editor): boolean => editor.state.doc.childCount === 1 && blankLine(editor.state.doc.firstChild);

/** Starts the document from a template: its text and its settings, as a document made from it has them. One undo step. */
export function putTemplate(editor: Editor, content: DocJSON): boolean {
  if (editor.isDestroyed || !editor.isEditable || !isBlank(editor) || !canShow(editor, content)) return false;
  return replaceDocument(editor, content, { emitUpdate: true });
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
  for (const { pos } of blocks) tr.setNodeAttribute(pos, DRAFTED, null).setNodeAttribute(pos, DRAFT_ID, null);
  editor.view.dispatch(closeHistory(marksAsTheyAre(asItIs(tr))));
  return true;
}

/** Whether someone suggested a change in it. */
const hasSuggestion = (node: PMNode) => {
  let has = false;
  node.descendants((child) => void (has ||= child.marks.some((m) => ["insertion", "deletion", "modification"].includes(m.type.name))));
  return has;
};

/**
 * Takes out what Spector wrote for one draft that nobody kept, changed, or suggested a change to. A list item or a list
 * with something of a person's in it stays, and so does another draft. The numbering goes with the last heading.
 */
export function removeDrafted(editor: Editor, id: string): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false;
  const { state } = editor;
  const starts = new Set(draftedIn(state).flatMap((b) => (b.id === id && !hasSuggestion(state.doc.nodeAt(b.pos)!) ? [b.pos] : [])));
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
  if (tr.doc.attrs.headingNumbering === DRAFT_SCHEME && !hasHeadings(tr.doc)) tr.setDocAttribute("headingNumbering", null);
  editor.view.dispatch(closeHistory(asItIs(tr)));
  return true;
}
