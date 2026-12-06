"use client";

import { clsx } from "clsx";
import { Tabs as TabsPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { FOCUS_RING } from "./scope";

/** Tabs. Arrow keys move between tabs; the selected one shows its panel. */
export function Tabs({ className, ...props }: ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root className={clsx("flex flex-col gap-3", className)} {...props} />;
}

/** The row of tabs. Give it an aria-label when no heading names it. */
export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={clsx("inline-flex w-fit items-center gap-1 rounded-control bg-muted p-1", className)}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={clsx(
        "touch-target inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] px-3 text-sm font-medium whitespace-nowrap",
        "text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50",
        "data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-[0_0_0_1px_var(--border)]",
        FOCUS_RING,
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={clsx("rounded-control", FOCUS_RING, className)} {...props} />;
}
