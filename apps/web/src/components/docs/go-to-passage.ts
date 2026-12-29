import { findPassage, passagesOf, type DocJSON, type PassageLink, type RewriteTarget } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { scrollWithin } from "@/lib/scroll-within";
import { deskTop } from "./desk";
import { focusSelection } from "./focus-selection";
import type { Spot } from "./rewrite-selection";
import { textIndex } from "./text-index";

/** How far below the top of the page's view a passage lands: the line above it still shows. */
const ABOVE = 72;

/** Where these passages are now, looked for by their words, so they're found after an edit above them. Null when one isn't there any more. */
export function spotsOfPassages(doc: Node, links: readonly PassageLink[]): Spot[] | null {
  const passages = passagesOf(doc.toJSON() as DocJSON);
  const { blocks } = textIndex(doc);
  const spots = links.flatMap((link) => {
    const block = blocks[findPassage(passages, link)?.index ?? -1];
    return block ? [{ from: block.pos, to: block.pos + block.end - block.start }] : [];
  });
  return spots.length === links.length ? spots : null;
}

/** The paragraphs these words are in, each whole: a comment on two words may ask for more than those two. */
export const spotsAround = (doc: Node, { from, to }: Spot): Spot[] =>
  textIndex(doc).blocks.flatMap(({ pos, start, end }) => (pos <= to && pos + end - start >= from ? [{ from: pos, to: pos + end - start }] : []));

/** Where the words that were selected are: in their place, or where they've moved to when they're in the document only once. Null when they can't be told. */
export function spotsOfTargets(doc: Node, targets: readonly RewriteTarget[]): Spot[] | null {
  const { text, blocks } = textIndex(doc);
  const spots = targets.flatMap(({ index, start, end, text: words }) => {
    const there = blocks[index];
    if (there && text.slice(there.start + start, there.start + end) === words) return [{ from: there.pos + start, to: there.pos + end }];
    const at = words ? text.indexOf(words) : -1;
    const block = at < 0 || text.includes(words, at + 1) ? undefined : blocks.find((b) => b.start <= at && at + words.length <= b.end);
    return block ? [{ from: block.pos + at - block.start, to: block.pos + at - block.start + words.length }] : [];
  });
  return spots.length === targets.length ? spots : null;
}

/** Selects this, or puts the caret here, near the top of the page's view. The keyboard goes there, unless a card is about to have it. */
export function goToSpot(editor: Editor, { from, to }: Spot, keyboard = true) {
  const { state, view } = editor;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
  if (keyboard) focusSelection(view);
  const $from = state.doc.resolve(from);
  const el = $from.depth ? view.nodeDOM($from.before()) : null;
  if (!(el instanceof HTMLElement)) return;
  const desk = el.closest<HTMLElement>("[data-doc-desk]");
  if (desk) desk.scrollTop += el.getBoundingClientRect().top - deskTop(desk) - ABOVE;
  else scrollWithin(el, { block: "center" });
}

/** Shows a passage an answer rests on: its words selected. False when those words aren't in the document any more. */
export function goToPassage(editor: Editor, link: PassageLink): boolean {
  const spot = editor.isDestroyed ? undefined : spotsOfPassages(editor.state.doc, [link])?.[0];
  if (spot) goToSpot(editor, spot);
  return Boolean(spot);
}
