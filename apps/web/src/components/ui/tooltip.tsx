"use client";

import { cn } from "@/lib/cn";
import { Tooltip as TooltipPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { UI_SCOPE } from "./scope";

/** Wrap the app (or a surface) once. Default delay 300ms. */
export function TooltipProvider({ delayDuration = 300, ...props }: ComponentProps<typeof TooltipPrimitive.Provider>) {
  return <TooltipPrimitive.Provider delayDuration={delayDuration} {...props} />;
}

/** A short hint on hover and keyboard focus. Never the only place information lives. */
export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

export function TooltipContent({ className, sideOffset = 6, children, ...props }: ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        sideOffset={sideOffset}
        className={cn(
          UI_SCOPE,
          "z-50 max-w-64 rounded-[8px] bg-foreground px-2.5 py-1.5 text-xs leading-5 text-background",
          "animate-[fade-in_120ms_ease-out]",
          className,
        )}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}
