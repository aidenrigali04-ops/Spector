"use client";

import { useSyncExternalStore } from "react";
import { effectiveTheme, readTheme, setTheme, subscribeTheme, type ThemeChoice } from "./theme";

export const THEME_LABELS: Record<ThemeChoice, string> = { system: "System", light: "Light", dark: "Dark" };

/**
 * The theme choice and the theme showing, for Settings and the account menu: both follow a change made in
 * either place, in another tab, or (for System) on the device. The server renders Light, the default.
 */
export function useTheme(): { choice: ThemeChoice; shown: "light" | "dark"; choose: (c: ThemeChoice) => void } {
  const choice = useSyncExternalStore(subscribeTheme, readTheme, () => "light" as const);
  const shown = useSyncExternalStore(subscribeTheme, () => effectiveTheme(readTheme()), () => "light" as const);
  return { choice, shown, choose: setTheme };
}
