// Plain module (no "use client"): the server layout inlines THEME_BOOT_SCRIPT, the settings page and the
// design page apply the choice. Browser-safe; nothing here reads storage except through the script.

export const THEME_KEY = "spector:theme";

export type ThemeChoice = "light" | "dark" | "system";

/** A stored value as a choice: anything unknown, or nothing stored, is system. */
export function parseTheme(raw: string | null): ThemeChoice {
  return raw === "light" || raw === "dark" ? raw : "system";
}

/**
 * Puts the choice on `<html>`: `light` or `dark` sets `color-scheme` for the whole page, portals included
 * (the tokens are `light-dark()`); system takes both off, so the device decides.
 */
export function applyTheme(choice: ThemeChoice, root: HTMLElement): void {
  root.classList.remove("light", "dark");
  if (choice !== "system") root.classList.add(choice);
}

/**
 * The stored theme, applied before the first paint so a chosen theme never flashes the other one.
 * Inlined in the root layout's head; the same rule as `parseTheme` and `applyTheme`, in a string.
 */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.classList.add(t)}catch(e){}`;
