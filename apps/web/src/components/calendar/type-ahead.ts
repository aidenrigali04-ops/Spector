/*
 * What's typed between asking for search and its field being on screen. Someone who types "/motion" in one go means a
 * search; without this the "m" would switch the calendar to Month and the rest would go nowhere.
 */

/** How long to wait for the field before the keys are the page's again. */
const PATIENCE = 5000;

let text: string | null = null;
let stop: (() => void) | null = null;

/** Starts keeping what's typed, for the search field to take. */
export function typeAhead(): void {
  stop?.();
  text = "";
  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Escape" || (e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true']")) {
      takeTypedAhead();
      return;
    }
    // Pressed again because nothing seemed to happen.
    if (e.key === "/" && !text) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (e.key === "Backspace") text = (text ?? "").slice(0, -1);
    else if (e.key.length === 1) text = (text ?? "") + e.key;
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const timer = window.setTimeout(() => takeTypedAhead(), PATIENCE);
  window.addEventListener("keydown", onKey, true);
  stop = () => {
    window.clearTimeout(timer);
    window.removeEventListener("keydown", onKey, true);
    stop = null;
  };
}

/** What was typed, once, and the keys are the page's again. Null when nobody asked for search, as after Back. */
export function takeTypedAhead(): string | null {
  stop?.();
  const typed = text;
  text = null;
  return typed;
}
