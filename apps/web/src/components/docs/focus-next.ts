/**
 * Moves the keyboard with `focus` once the browser has drawn, unless a menu was opened meanwhile: the keyboard is in
 * it, and taking it away would close it.
 */
export function focusNext(focus: () => void): void {
  const before = document.activeElement;
  requestAnimationFrame(() => {
    const menu = document.activeElement?.closest("[role='menu']");
    if (menu && !menu.contains(before)) return;
    focus();
  });
}
