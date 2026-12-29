import type { EditorView } from "@tiptap/pm/view";
import { scrollPaddingTop } from "@/lib/scroll-within";

/** Where what the desk shows begins on the screen: under the ruler, which lies over its top (doc-page.tsx). */
export const deskTop = (desk: HTMLElement): number =>
  desk.getBoundingClientRect().top + scrollPaddingTop(desk);

/** Space kept between the caret and the desk's edge when the caret is brought back into view (ProseMirror's own). */
const CARET_MARGIN = 5;

/**
 * The caret in view: the desk scrolls by as little as it takes to show the caret's line, as ProseMirror's
 * scrollIntoView would, but nothing around the desk moves (that one scrolls every scrolling ancestor, the shell's
 * frame included). The caret itself is shown, not its block: a paragraph can run over several pages.
 */
export function showCaret(view: EditorView): void {
  if (view.isDestroyed) return;
  const desk = view.dom.closest<HTMLElement>("[data-doc-desk]");
  if (!desk) return;
  const caret = view.coordsAtPos(view.state.selection.head);
  const top = deskTop(desk);
  const { bottom } = desk.getBoundingClientRect();
  if (caret.top < top) desk.scrollTop -= top - caret.top + CARET_MARGIN;
  else if (caret.bottom > bottom) desk.scrollTop += caret.bottom - bottom + CARET_MARGIN;
}
