// Plain module (no "use client"): the root layout inlines THEME_BOOT_SCRIPT; Settings, the account menu
// toggle and the design page share one store (`readTheme`, `setTheme`, `subscribeTheme`). Browser-safe: storage
// and `document` are touched only inside the functions below, never on import.

export const THEME_KEY = "spector:theme";

export type ThemeChoice = "light" | "dark" | "system";

/** A stored value as a choice: anything unknown, or nothing stored, is light, the default (owner, 2026-12-25). */
export function parseTheme(raw: string | null): ThemeChoice {
  return raw === "dark" || raw === "system" ? raw : "light";
}

/**
 * Puts the choice on `<html>`, one class at a time: `light` or `dark` sets `color-scheme` for the whole page,
 * portals included (globals.css: `:root.dark`); `system` lets the device decide (`:root.system`). A page with no
 * class at all is light.
 */
export function applyTheme(choice: ThemeChoice, root: HTMLElement): void {
  root.classList.remove("light", "dark", "system");
  root.classList.add(choice);
}

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/** The choice now: the stored one. Where storage is blocked, the class already on `<html>` stands in. */
export function readTheme(): ThemeChoice {
  if (typeof window === "undefined") return "light";
  try {
    return parseTheme(window.localStorage.getItem(THEME_KEY));
  } catch {
    const classes = document.documentElement.classList;
    return classes.contains("dark") ? "dark" : classes.contains("system") ? "system" : "light";
  }
}

/** Saves the choice (light, the default, clears it), puts it on `<html>` and tells every control in this tab. */
export function setTheme(choice: ThemeChoice): void {
  try {
    if (choice === "light") window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Not remembered across reloads; `<html>` still carries it for this page.
  }
  applyTheme(choice, document.documentElement);
  notify();
}

/**
 * Runs `callback` when the choice changes: here (`setTheme`), in another tab (the `storage` event, which
 * also re-applies it to this page), or, for system, when the device flips between light and dark.
 * Returns the unsubscribe.
 */
export function subscribeTheme(callback: () => void): () => void {
  listeners.add(callback);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== THEME_KEY) return;
    applyTheme(readTheme(), document.documentElement);
    callback();
  };
  window.addEventListener("storage", onStorage);
  const media = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  media?.addEventListener?.("change", callback);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", onStorage);
    media?.removeEventListener?.("change", callback);
  };
}

/** The theme showing for a choice: light or dark as chosen; system is whatever the device shows. */
export function effectiveTheme(choice: ThemeChoice): "light" | "dark" {
  if (choice !== "system") return choice;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * The stored theme, applied before the first paint so a chosen theme never flashes the other one.
 * Inlined in the root layout's head; the same rule as `parseTheme` and `applyTheme`, in a string.
 */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");document.documentElement.classList.add(t==="dark"||t==="system"?t:"light")}catch(e){document.documentElement.classList.add("light")}`;
