"use client";

import { Button } from "@/components/ui-classic/button";
import { effectiveTheme, readTheme, setTheme, subscribeTheme } from "@/lib/theme";
import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

const showing = () => effectiveTheme(readTheme());
/** The server and the hydrating render know no device: light, then the real one as soon as it hydrates. */
const showingOnServer = () => "light" as const;

/**
 * The sidebar's theme switch: one icon button that flips between light and dark, whichever is showing now
 * (Match device counts as what the device shows; it stays in Settings). Sun while dark shows, moon while
 * light shows. It shares the store with Settings, so both follow each other, in this tab and in others.
 */
export function ThemeToggle() {
  const current = useSyncExternalStore(subscribeTheme, showing, showingOnServer);
  const next = current === "dark" ? "light" : "dark";
  const label = `Switch to ${next} theme`;
  const Icon = current === "dark" ? Sun : Moon;
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={() => setTheme(next)}
      className="shrink-0 text-muted-foreground"
    >
      <Icon aria-hidden />
    </Button>
  );
}
