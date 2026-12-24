/** The box around the chat composer (ChatColumn's dock). The composer's own input id is per instance. */
export const COMPOSER_DOCK = "[data-composer-dock]";

/** The composer's input itself, inside the dock: a plain field first, then the editor it becomes. */
export const COMPOSER_INPUT = `${COMPOSER_DOCK} [data-composer-input]`;

/**
 * Puts the keyboard in the chat composer on screen. A route kept hidden can hold another copy, which can't take
 * focus, so each is tried in turn. True if one took it.
 */
export function focusComposer(): boolean {
  for (const input of document.querySelectorAll<HTMLElement>(COMPOSER_INPUT)) {
    input.focus({ preventScroll: true });
    if (document.activeElement === input) return true;
  }
  return false;
}
