"use client";

import { menuItem } from "@/components/ui";
import { useTheme } from "@/lib/use-theme";
import { Moon, Sun } from "lucide-react";
import { DropdownMenu } from "radix-ui";

export const DARK_THEME_LABEL = "Dark theme";
export const LIGHT_THEME_LABEL = "Light theme";

/**
 * The account menu's quick switch: flips to the other theme from the one showing, and saves it (Settings,
 * Theme, has System). The menu stays open so the change is seen in place.
 */
export function ThemeMenuItem() {
  const { shown, choose } = useTheme();
  const next = shown === "dark" ? "light" : "dark";
  return (
    <DropdownMenu.Item
      className={menuItem}
      onSelect={(e) => {
        e.preventDefault();
        choose(next);
      }}
    >
      {next === "dark" ? <Moon aria-hidden /> : <Sun aria-hidden />}
      {next === "dark" ? DARK_THEME_LABEL : LIGHT_THEME_LABEL}
    </DropdownMenu.Item>
  );
}
