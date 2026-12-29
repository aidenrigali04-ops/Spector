import { findPassage, passagesOf, type DocJSON, type PassageLink } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { scrollWithin } from "@/lib/scroll-within";
import { deskTop } from "./desk";
import { focusSelection } from "./focus-selection";
import { textIndex } from "./text-index";

/** How far below the top of the page's view a passage lands: the line above it still shows. */
const ABOVE = 72;

/**
 * Shows a passage an answer rests on: its words selected, near the top of the page. It's looked for by its words, so
 * it's found after an edit above it. False when those words aren't in the document any more.
 */
export function goToPassage(editor: Editor, link: PassageLink): boolean {
  if (editor.isDestroyed) return false;
  const { state, view } = editor;
  const passage = findPassage(passagesOf(state.doc.toJSON() as DocJSON), link);
  const block = passage ? textIndex(state.doc).blocks[passage.index] : undefined;
  if (!block) return false;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, block.pos, block.pos + block.end - block.start)));
  focusSelection(view);
  const el = view.nodeDOM(block.pos - 1);
  if (!(el instanceof HTMLElement)) return true;
  const desk = el.closest<HTMLElement>("[data-doc-desk]");
  if (desk) desk.scrollTop += el.getBoundingClientRect().top - deskTop(desk) - ABOVE;
  else scrollWithin(el, { block: "center" });
  return true;
}
