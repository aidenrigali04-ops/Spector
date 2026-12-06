"use client";

import { clsx } from "clsx";
import { ScrollArea as ScrollPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { FOCUS_RING } from "./scope";

export type ScrollAreaProps = ComponentProps<typeof ScrollPrimitive.Root> & {
  /** Names the scrolling region. With a label the viewport is a focusable region, so the keyboard can scroll it. */
  label?: string;
};

/** A scrolling box with a thin, token-coloured scrollbar. Set its height with className. */
export function ScrollArea({ label, className, children, ...props }: ScrollAreaProps) {
  return (
    <ScrollPrimitive.Root className={clsx("relative overflow-hidden", className)} {...props}>
      <ScrollPrimitive.Viewport
        className={clsx("size-full rounded-[inherit]", FOCUS_RING, "focus-visible:outline-offset-[-2px]")}
        {...(label ? { role: "region", "aria-label": label, tabIndex: 0 } : {})}
      >
        {children}
      </ScrollPrimitive.Viewport>
      <Scrollbar orientation="vertical" />
      <Scrollbar orientation="horizontal" />
      <ScrollPrimitive.Corner />
    </ScrollPrimitive.Root>
  );
}

function Scrollbar({ orientation }: { orientation: "vertical" | "horizontal" }) {
  return (
    <ScrollPrimitive.Scrollbar
      orientation={orientation}
      className={clsx(
        "flex touch-none p-0.5 select-none",
        orientation === "vertical" ? "h-full w-2.5" : "h-2.5 flex-col",
      )}
    >
      <ScrollPrimitive.Thumb className="relative flex-1 rounded-full bg-border hover:bg-input" />
    </ScrollPrimitive.Scrollbar>
  );
}
