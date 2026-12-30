"use client";

import { Tooltip } from "radix-ui";

/** Wrap the app once. Tooltips wait 300ms on first hover, then open instantly while you move between them. */
export function TooltipProvider({ children }: { children: React.ReactNode }) {
  return (
    <Tooltip.Provider delayDuration={300} skipDelayDuration={300}>
      {children}
    </Tooltip.Provider>
  );
}

/**
 * A tooltip for anything without a visible label, with its shortcut when it has one. Paper, not ink:
 * black is only ever for words.
 */
export function Tip({
  label,
  shortcut,
  side = "bottom",
  children,
}: {
  label: React.ReactNode;
  shortcut?: string;
  side?: "top" | "bottom" | "left" | "right";
  children: React.ReactNode;
}) {
  return (
    <Tooltip.Root>
      {/* On focus only when the keyboard brought it: a menu or dialog that closes gives its button the focus back, and a tooltip nobody asked for would sit over what's below. */}
      <Tooltip.Trigger asChild onFocus={(e) => !e.currentTarget.matches(":focus-visible") && e.preventDefault()}>
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="z-[var(--z-toast)] flex max-w-64 items-center gap-2 rounded-md bg-card px-2 py-1 text-xs font-medium text-ink shadow-float animate-menu"
        >
          {label}
          {shortcut ? <span className="font-normal text-muted">{shortcut}</span> : null}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
