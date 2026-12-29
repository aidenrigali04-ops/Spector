import type { EditorView } from "@tiptap/pm/view";

/**
 * The keyboard to the text, at the editor's own selection. Focusing its element alone lets the browser put a caret at
 * the start of the text until the editor puts it right, 20 milliseconds later: what's typed first would go there. A
 * document that can't be edited takes the keyboard too, to read and select from there.
 */
export function focusSelection(view: EditorView): void {
  if (view.editable) view.focus();
  else view.dom.focus({ preventScroll: true });
}
