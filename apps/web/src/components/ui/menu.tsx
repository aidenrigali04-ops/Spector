"use client";

import { cn } from "@/lib/cn";
import { Check } from "lucide-react";
import { DropdownMenu as MenuPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { UI_SCOPE } from "./scope";

/**
 * A dropdown menu (Radix DropdownMenu). Opens with Enter, Space or ↓ on the trigger; arrow keys move;
 * Escape closes and returns focus to the trigger. Use MenuRadioGroup for a choice such as the mode.
 */
export const Menu = MenuPrimitive.Root;
export const MenuTrigger = MenuPrimitive.Trigger;
export const MenuGroup = MenuPrimitive.Group;
export const MenuRadioGroup = MenuPrimitive.RadioGroup;

export function MenuContent({ className, sideOffset = 6, align = "start", ...props }: ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content
        sideOffset={sideOffset}
        align={align}
        className={cn(
          UI_SCOPE,
          "z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-48 overflow-y-auto rounded-control border border-border bg-popover p-1 text-popover-foreground",
          "shadow-[0_8px_24px_rgb(12_18_26/0.08)] animate-[fade-in_120ms_ease-out]",
          className,
        )}
        {...props}
      />
    </MenuPrimitive.Portal>
  );
}

/**
 * Highlight (pointer or keyboard) uses --accent; keyboard focus also gets the ring colour as an inset
 * edge. Forced-colours mode drops backgrounds and box-shadows, so the highlighted item also carries a
 * transparent outline, which that mode paints in the system highlight colour.
 */
const ITEM = cn(
  "relative flex min-h-11 cursor-pointer items-center gap-2 rounded-[7px] px-2.5 text-sm outline-hidden select-none sm:min-h-9",
  "data-highlighted:bg-accent data-highlighted:text-accent-foreground focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]",
  "data-highlighted:outline-2 data-highlighted:-outline-offset-2 data-highlighted:outline-solid data-highlighted:outline-transparent",
  "forced-colors:data-highlighted:outline-[Highlight]",
  "data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
);

/** Destructive items stay red when highlighted, on a red-tinted surface (6:1 light, 7.5:1 dark). */
const DESTRUCTIVE_ITEM =
  "text-destructive data-highlighted:bg-destructive-subtle data-highlighted:text-destructive-subtle-foreground";

export function MenuItem({ className, destructive, ...props }: ComponentProps<typeof MenuPrimitive.Item> & { destructive?: boolean }) {
  return <MenuPrimitive.Item className={cn(ITEM, destructive && DESTRUCTIVE_ITEM, className)} {...props} />;
}

export function MenuRadioItem({ className, children, ...props }: ComponentProps<typeof MenuPrimitive.RadioItem>) {
  return (
    <MenuPrimitive.RadioItem className={cn(ITEM, "pr-8", className)} {...props}>
      {children}
      <MenuPrimitive.ItemIndicator className="absolute right-2.5 flex">
        <Check aria-hidden className="text-primary" />
      </MenuPrimitive.ItemIndicator>
    </MenuPrimitive.RadioItem>
  );
}

export function MenuLabel({ className, ...props }: ComponentProps<typeof MenuPrimitive.Label>) {
  return <MenuPrimitive.Label className={cn("px-2.5 pt-2 pb-1 text-xs font-medium text-muted-foreground", className)} {...props} />;
}

export function MenuSeparator({ className, ...props }: ComponentProps<typeof MenuPrimitive.Separator>) {
  return <MenuPrimitive.Separator className={cn("-mx-1 my-1 h-px bg-border", className)} {...props} />;
}
