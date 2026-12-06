"use client";

import { cn } from "@/lib/cn";
import { Tooltip as TooltipPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { MENU_SURFACE } from "./menu";
import { UI_SCOPE } from "./scope";

/**
 * A rich preview on hover and keyboard focus, e.g. a citation's status, reason and passage. Built on the
 * tooltip primitive so focus opens it too and Escape closes it; its content is read as the trigger's
 * description. Non-interactive: put actions on the trigger itself (a click or Enter), never inside.
 * Needs a TooltipProvider above it (AppFrame has one).
 */
export const HoverCard = TooltipPrimitive.Root;
export const HoverCardTrigger = TooltipPrimitive.Trigger;

/** The floating surface: the menus' family (12px radius, hairline, float shadow), padded 16px, 360px wide at most. */
export function HoverCardContent({ className, sideOffset = 8, children, ...props }: ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        sideOffset={sideOffset}
        collisionPadding={16}
        className={cn(
          UI_SCOPE,
          MENU_SURFACE,
          "z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2 p-4 text-small",
          "animate-[fade-in_120ms_ease-out] motion-reduce:animate-none",
          className,
        )}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}
