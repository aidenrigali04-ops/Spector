"use client";

import { cn } from "@/lib/cn";
import { Separator as SeparatorPrimitive } from "radix-ui";
import type { ComponentProps } from "react";

/**
 * A hairline. Semantic by default (role="separator", aria-orientation when vertical); pass
 * `decorative` when it only draws a line, so screen readers skip it.
 */
export function Separator({
  orientation = "horizontal",
  decorative = false,
  className,
  ...props
}: ComponentProps<typeof SeparatorPrimitive.Root>) {
  return (
    <SeparatorPrimitive.Root
      orientation={orientation}
      decorative={decorative}
      className={cn("shrink-0 bg-border", orientation === "horizontal" ? "h-px w-full" : "w-px self-stretch", className)}
      {...props}
    />
  );
}
