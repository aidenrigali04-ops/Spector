import {
  FOOTNOTE,
  hasWords,
  inlineText,
  newSuggestionId,
  rewriteParts,
  type DocJSON,
  type Kept,
  type RewriteTarget,
  type RewrittenPiece,
} from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Mark, MarkType, Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import { asItIs, type SuggestionAuthor } from "./extensions/suggestions";
import { textIndex } from "./text-index";

/*
 * Rewriting what's selected (Slice 8, Task 37), on the editor's side: which stretches of which paragraphs are
 * selected, as the server reads them (packages/core/src/docs/rewrite.ts), and a rewrite put in as suggestions.
 */

/** A place in the document. */
export interface Spot {
  from: number;
  to: number;
}

const LETTER = /[\p{L}\p{N}]/u;

/** Whether these places hold a word: something to rewrite or ask about. Quick, since it's asked as the selection moves. */
export function holdWords(doc: ProseMirrorNode, spots: readonly Spot[]): boolean {
  let found = false;
  for (const { from, to } of spots)
    if (to > from)
      doc.nodesBetween(from, to, (node, pos) => {
        if (found || node.type.name === FOOTNOTE) return false;
        if (node.isText) found = hasWords(node.text!.slice(Math.max(0, from - pos), to - pos));
        return !found;
      });
  return found;
}

/** What's selected, in the document's order: a table's cells come with the one the drag ended in first. */
export const spotsOf = (state: EditorState): Spot[] =>
  state.selection.empty ? [] : state.selection.ranges.map((r) => ({ from: r.$from.pos, to: r.$to.pos })).sort((a, b) => a.from - b.from);

/**
 * What's selected, as it's shown beside a question about it: a line for each paragraph, a chip as its name, and what's
 * suggested as it would read, unless nothing else is selected.
 */
export function wordsAt(doc: ProseMirrorNode, spots: readonly Spot[]): string {
  return linesAt(doc, spots, false) || linesAt(doc, spots, true);
}

function linesAt(doc: ProseMirrorNode, spots: readonly Spot[], deleted: boolean): string {
  const lines: string[] = [];
  for (const { from, to } of spots)
    doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isTextblock) return true;
      let line = "";
      node.forEach((child, offset) => {
        const at = pos + 1 + offset;
        if (at >= to || at + child.nodeSize <= from) return;
        if (!deleted && [node, child].some((n) => n.marks.some((m) => m.type.name === "deletion"))) return;
        line += child.isText ? child.text!.slice(Math.max(0, from - at), to - at) : inlineText(child.toJSON() as DocJSON);
      });
      if (line.trim()) lines.push(line);
      return false;
    });
  return lines.join("\n").trim();
}

/**
 * The stretch of each paragraph these places take in, out to the ends of the words they cut. A paragraph with no words
 * in its stretch is left out.
 */
export function targetsAt(doc: ProseMirrorNode, spots: readonly Spot[]): { target: RewriteTarget; spot: Spot }[] {
  const { text, blocks } = textIndex(doc);
  const out: { target: RewriteTarget; spot: Spot }[] = [];
  blocks.forEach((block, index) => {
    const line = text.slice(block.start, block.end);
    for (const { from, to } of spots) {
      let start = Math.max(from - block.pos, 0);
      let end = Math.min(to - block.pos, line.length);
      if (start >= end || !hasWords(line.slice(start, end))) continue;
      while (start > 0 && LETTER.test(line[start]!) && LETTER.test(line[start - 1]!)) start--;
      while (end < line.length && LETTER.test(line[end - 1]!) && LETTER.test(line[end]!)) end++;
      out.push({ target: { index, start, end, text: line.slice(start, end) }, spot: { from: block.pos + start, to: block.pos + end } });
      break;
    }
  });
  return out;
}

/** Whether a suggestion can be made on this: not on code, nor on what has one already, which it would take the place of. */
const takesSuggestion = (node: ProseMirrorNode, mark: MarkType) => !node.marks.some((m) => m.type.excludes(mark));

/**
 * What a rewrite was made from, as it is in the document now: each character's place, and the end after the last. Null
 * when it isn't one stretch of a paragraph any more, or part of it can't take a suggestion now.
 */
function readAt(doc: ProseMirrorNode, { from, to }: Spot, kept: readonly Kept[]): { text: string; at: number[] } | null {
  if (from >= to || to > doc.content.size) return null;
  const $from = doc.resolve(from);
  const parent = $from.parent;
  const { insertion, deletion } = doc.type.schema.marks;
  if (!insertion || !deletion || !parent.isTextblock || to > $from.end() || !parent.type.allowsMarkType(insertion)) return null;
  // In a paragraph, a list or a row that's suggested in or out whole.
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).marks.some((m) => m.type === insertion || m.type === deletion)) return null;
  let text = "";
  const at: number[] = [];
  let k = 0;
  let whole = true;
  parent.forEach((child, offset) => {
    const start = $from.start() + offset;
    const [a, b] = [Math.max(from, start), Math.min(to, start + child.nodeSize)];
    if (a >= b) return;
    if (!takesSuggestion(child, insertion)) whole = false;
    if (child.isText) {
      for (let i = a; i < b; i++) at.push(i);
      text += child.text!.slice(a - start, b - start);
    } else {
      const thing = kept[k++];
      if (!thing || a !== start || b !== start + child.nodeSize) whole = false;
      at.push(a);
      text += thing?.mark ?? " ";
    }
  });
  return whole && k === kept.length ? { text, at: [...at, to] } : null;
}

/**
 * New words look like those they take the place of, in what those have in common (one bold word doesn't make the rest
 * bold), or like those before them; they're no part of a link they only stand by.
 */
export function marksFor(doc: ProseMirrorNode, from: number, to: number, start: number): readonly Mark[] {
  const marks = (pos: number) => (doc.nodeAt(pos)?.isText ? doc.nodeAt(pos)!.marks : []);
  if (from < to) {
    let shared = marks(from);
    doc.nodesBetween(from, to, (node) => {
      if (node.isText) shared = shared.filter((m) => m.isInSet(node.marks));
    });
    return shared;
  }
  return (to > start ? marks(to - 1) : marks(to)).filter((m) => m.type.name !== "link");
}

/**
 * Puts a rewrite in as this person's suggestions, one for each paragraph, whatever mode they're in: only the words that
 * change, so everything else keeps its formatting. False, and nothing changed, when the text isn't what was rewritten
 * any more.
 */
export function suggestRewrite(editor: Editor, pieces: readonly RewrittenPiece[], spots: readonly Spot[], author: SuggestionAuthor): boolean {
  if (editor.isDestroyed || pieces.length !== spots.length) return false;
  const { state } = editor;
  const { doc, schema } = state;
  const { insertion, deletion } = schema.marks;
  if (!insertion || !deletion) return false;
  const places = pieces.map((piece, i) => readAt(doc, spots[i]!, piece.kept));
  if (places.some((place, i) => place?.text !== pieces[i]!.before)) return false;

  const tr = state.tr;
  // From the end back, so the places before a change stay where they were.
  for (let p = pieces.length - 1; p >= 0; p--) {
    const { before, after } = pieces[p]!;
    if (before === after) continue;
    const { at } = places[p]!;
    const by = { id: newSuggestionId(), by: author.id, name: author.name };
    const parts = rewriteParts(before, after);
    let i = before.length;
    for (let k = parts.length - 1; k >= 0; k--) {
      const part = parts[k]!;
      if (part.kind === "added") {
        const replaced = parts[k - 1]?.kind === "removed" ? parts[k - 1]!.text.length : 0;
        const marks = marksFor(doc, at[i - replaced]!, at[i]!, spots[p]!.from);
        tr.insert(at[i]!, schema.text(part.text, insertion.create(by).addToSet(marks)));
        continue;
      }
      if (part.kind === "removed") tr.addMark(at[i - part.text.length]!, at[i]!, deletion.create(by));
      i -= part.text.length;
    }
  }
  if (!tr.docChanged) return false;
  // One undo takes it back, and nothing typed just before.
  editor.view.dispatch(closeHistory(asItIs(tr)));
  return true;
}
