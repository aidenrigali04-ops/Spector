import type { Editor } from "@tiptap/react";
import { showCaret } from "./desk";

/** A menu, or a box from the toolbar, that's open; one that's closing says so in data-state. */
const OPEN = ":is([role='menu'], [role='listbox'], [role='dialog'])[data-state='open']";

/**
 * Moves the keyboard with `focus` once the browser has drawn, unless it's in an open menu or box by then: that was
 * opened meanwhile, and taking the keyboard out of it would close it.
 */
export function focusNext(focus: () => void): void {
  requestAnimationFrame(() => {
    if (!document.activeElement?.closest(OPEN)) focus();
  });
}

/** The keyboard in the text, now. Tiptap's own focus command waits another frame, in which a menu can be opened. */
export function focusText(editor: Editor): void {
  if (editor.isDestroyed || editor.view.hasFocus()) return;
  editor.view.focus();
  showCaret(editor.view);
}
