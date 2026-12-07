"use client";

import { Tooltip } from "radix-ui";

/** Wrap the app once. Tooltips wait 500ms on first hover, then open instantly while you move between them. */
export function TooltipProvider({ children }: { children: React.ReactNode }) {
  return (
    <Tooltip.Provider delayDuration={500} skipDelayDuration={300}>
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
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="z-[var(--z-toast)] flex max-w-64 items-center gap-2 rounded-md bg-card px-2 py-1 text-xs font-medium text-ink shadow-float animate-fade"
        >
          {label}
          {shortcut ? <span className="font-normal text-muted">{shortcut}</span> : null}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
