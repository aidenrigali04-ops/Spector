import { clauseSection, DRAFT_ID, DRAFTED, DRAFT_SCHEME, draftedOf, draftedSection, draftTitle, type DocJSON, type DraftOutline, type WrittenBlock } from "@spector/core/docs";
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
export type Written = ({ blocks: readonly WrittenBlock[] } | { clause: readonly DocJSON[] }) & {
  /** What to check in the document's title and in the section's name. */
  named?: { title: string[]; section: string[] };
};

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
  const { named } = written;
  const how = { numbered, id, unsure: named?.section };
  const body = "clause" in written ? clauseSection(section, written.clause, how) : draftedSection(section, written.blocks, how);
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

/**
 * Starts the document from a template: its text and its settings. A template with no styles of its own has the ones the
 * document began with, the firm's, as a document made from it does. One undo step.
 */
export function putTemplate(editor: Editor, content: DocJSON): boolean {
  if (editor.isDestroyed || !editor.isEditable || !isBlank(editor) || !canShow(editor, content)) return false;
  const styles = content.attrs?.styles ?? (editor.state.doc.attrs.styles as unknown);
  return replaceDocument(editor, { ...content, attrs: { ...content.attrs, ...(styles ? { styles } : {}) } }, { emitUpdate: true });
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
 * Takes out what Spector wrote for one draft that nobody kept, changed, or suggested a change to: its empty lines too,
 * and a rule between two parts that go. A list item, a list or a table with something of a person's in it stays, and so
 * does another draft. The numbering goes with the last heading.
 */
export function removeDrafted(editor: Editor, id: string): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false;
  const { state } = editor;
  if (!draftedIn(state).some((b) => b.id === id && !hasSuggestion(state.doc.nodeAt(b.pos)!))) return false;
  const all = (node: PMNode, pos: number): boolean => {
    if (node.isTextblock) return node.attrs[DRAFT_ID] === id && draftedOf(node.attrs[DRAFTED]) !== null && !hasSuggestion(node);
    let every = node.childCount > 0;
    node.forEach((child, offset) => void (every &&= all(child, pos + 1 + offset)));
    return every;
  };
  const gone: { from: number; to: number }[] = [];
  /** A rule after something that goes: it goes too when what's after it does, or nothing is. */
  let rule: { from: number; to: number } | null = null;
  state.doc.descendants((node, pos) => {
    const at = { from: pos, to: pos + node.nodeSize };
    if (node.type.name === "horizontalRule") {
      if (gone.at(-1)?.to === pos) rule = at;
      return false;
    }
    const goes = all(node, pos);
    if (rule && goes && rule.to === pos) gone.push(rule);
    rule = null;
    if (!goes) return !node.isTextblock;
    gone.push(at);
    return false;
  });
  if (rule) gone.push(rule);
  const { tr } = state;
  for (const { from, to } of gone.reverse()) tr.delete(from, to);
  if (tr.doc.attrs.headingNumbering === DRAFT_SCHEME && !hasHeadings(tr.doc)) tr.setDocAttribute("headingNumbering", null);
  editor.view.dispatch(closeHistory(asItIs(tr)));
  return true;
}
