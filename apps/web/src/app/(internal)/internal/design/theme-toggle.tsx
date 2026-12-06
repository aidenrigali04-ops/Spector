"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

type Theme = "system" | "light" | "dark";

/**
 * Previews the new tokens in light or dark without changing the OS theme. Puts `light` or `dark` on
 * <html>, which sets color-scheme for every `.spector-ui` subtree, portals included. Ink & Glass
 * screens follow the OS media query and are unaffected.
 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("system");

  useEffect(() => {
    const html = document.documentElement;
    html.classList.remove("light", "dark");
    if (theme !== "system") html.classList.add(theme);
    return () => html.classList.remove("light", "dark");
  }, [theme]);

  return (
    <div role="group" aria-label="Theme" className="flex gap-1 rounded-control bg-muted p-1">
      {(["system", "light", "dark"] as const).map((t) => (
        <Button
          key={t}
          size="sm"
          variant={theme === t ? "outline" : "ghost"}
          aria-pressed={theme === t}
          onClick={() => setTheme(t)}
          className="capitalize"
        >
          {t}
        </Button>
      ))}
    </div>
  );
}
