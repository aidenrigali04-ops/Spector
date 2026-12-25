"use client";

import { cn } from "@/lib/cn";
import { Check, ChevronRight } from "lucide-react";
import { DropdownMenu as MenuPrimitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";

/**
 * A dropdown menu (Radix DropdownMenu). Opens with Enter, Space or ↓ on the trigger; arrow keys move;
 * Escape closes and returns focus to the trigger. Use MenuRadioGroup for a choice such as the mode.
 */
export const Menu = MenuPrimitive.Root;
export const MenuTrigger = MenuPrimitive.Trigger;
export const MenuGroup = MenuPrimitive.Group;
export const MenuRadioGroup = MenuPrimitive.RadioGroup;

/**
 * The floating surface shared by menus and the composer's slash listbox, so they read as one family:
 * 12px outer radius, a hairline, the float shadow.
 */
export const MENU_SURFACE = "surface-menu p-1.5";

/**
 * A rich row (title over a one-line description): 10px vertical and 12px horizontal padding, 10px radius,
 * a quiet tint when active. The surface's 6px padding (p-1.5) is geometry: it insets the 10px rows
 * concentrically inside the 12px radius (12 - 6 = 6 ≈ the row radius's visual gap).
 */
export const MENU_ROW = "flex min-h-11 items-start gap-3 rounded-md px-3 py-2.5 text-left";

export function MenuContent({
  className,
  sideOffset = 6,
  align = "start",
  ...props
}: ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content
        sideOffset={sideOffset}
        align={align}
        className={cn(
          MENU_SURFACE,
          "z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-48 overflow-y-auto animate-menu",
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
  "relative flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm outline-hidden select-none sm:min-h-9",
  "data-highlighted:bg-surface data-highlighted:text-ink focus-visible:shadow-[inset_0_0_0_2px_var(--cta)]",
  "data-highlighted:outline-2 data-highlighted:-outline-offset-2 data-highlighted:outline-solid data-highlighted:outline-transparent",
  "forced-colors:data-highlighted:outline-[Highlight]",
  "data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
);

/** Destructive items stay red when highlighted, on a red-tinted surface (6:1 light, 7.5:1 dark). */
const DESTRUCTIVE_ITEM = "text-danger data-highlighted:bg-danger-soft data-highlighted:text-danger";

export function MenuItem({
  className,
  destructive,
  ...props
}: ComponentProps<typeof MenuPrimitive.Item> & { destructive?: boolean }) {
  return (
    <MenuPrimitive.Item
      className={cn(ITEM, destructive && DESTRUCTIVE_ITEM, className)}
      {...props}
    />
  );
}

export function MenuRadioItem({
  className,
  children,
  ...props
}: ComponentProps<typeof MenuPrimitive.RadioItem>) {
  return (
    <MenuPrimitive.RadioItem className={cn(ITEM, "pr-8", className)} {...props}>
      {children}
      <MenuPrimitive.ItemIndicator className="absolute right-2.5 flex">
        <Check aria-hidden className="text-cta-ink" />
      </MenuPrimitive.ItemIndicator>
    </MenuPrimitive.RadioItem>
  );
}

/** A menu inside a menu: → or Enter opens it, ← closes it. */
export const MenuSub = MenuPrimitive.Sub;

export function MenuSubTrigger({ className, children, ...props }: ComponentProps<typeof MenuPrimitive.SubTrigger>) {
  return (
    <MenuPrimitive.SubTrigger className={cn(ITEM, "data-[state=open]:bg-surface", className)} {...props}>
      {children}
      <ChevronRight aria-hidden className="ml-auto text-icon" />
    </MenuPrimitive.SubTrigger>
  );
}

export function MenuSubContent({ className, sideOffset = 6, ...props }: ComponentProps<typeof MenuPrimitive.SubContent>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.SubContent
        sideOffset={sideOffset}
        className={cn(MENU_SURFACE, "z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-44 overflow-y-auto animate-menu", className)}
        {...props}
      />
    </MenuPrimitive.Portal>
  );
}

export function MenuLabel({ className, ...props }: ComponentProps<typeof MenuPrimitive.Label>) {
  return (
    <MenuPrimitive.Label
      className={cn("px-2.5 pt-2 pb-1 text-xs font-medium text-muted", className)}
      {...props}
    />
  );
}

export function MenuSeparator({
  className,
  ...props
}: ComponentProps<typeof MenuPrimitive.Separator>) {
  // Full bleed across the surface: the inset matches MenuContent's 6px padding (p-1.5).
  return (
    <MenuPrimitive.Separator
      className={cn("divider -mx-1.5 my-1.5", className)}
      {...props}
    />
  );
}

type RichContent = {
  /** The row's name. */
  title: string;
  /** One line under the name. */
  description?: string;
  /** Before the text, e.g. an upload icon. Hidden from screen readers. */
  icon?: ReactNode;
};

function RichText({ title, description, extra }: RichContent & { extra?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="text-sm font-medium">{title}</span>
      {description ? <span className="text-xs text-muted">{description}</span> : null}
      {extra}
    </span>
  );
}

const RICH_ITEM = cn(ITEM, MENU_ROW, "sm:min-h-11 [&_svg]:mt-0.5");

/** A rich menu item: an icon, a title and a one-line description, e.g. "Upload a file". */
export function MenuRichItem({
  title,
  description,
  icon,
  className,
  ...props
}: Omit<ComponentProps<typeof MenuPrimitive.Item>, "children" | "title"> & RichContent) {
  return (
    <MenuPrimitive.Item className={cn(RICH_ITEM, className)} {...props}>
      {icon ? (
        <span aria-hidden className="flex text-muted">
          {icon}
        </span>
      ) : null}
      <RichText title={title} description={description} />
    </MenuPrimitive.Item>
  );
}

/**
 * A rich radio item: a check mark column (shown on the selected one), a title, a one-line description
 * and, optionally, more under it (`extra`, e.g. meters).
 */
export function MenuRichRadioItem({
  title,
  description,
  extra,
  className,
  ...props
}: Omit<ComponentProps<typeof MenuPrimitive.RadioItem>, "children" | "title"> &
  Omit<RichContent, "icon"> & { extra?: ReactNode }) {
  return (
    <MenuPrimitive.RadioItem className={cn(RICH_ITEM, className)} {...props}>
      <span aria-hidden className="flex size-4 shrink-0">
        <MenuPrimitive.ItemIndicator className="flex">
          <Check className="text-cta-ink" />
        </MenuPrimitive.ItemIndicator>
      </span>
      <RichText title={title} description={description} extra={extra} />
    </MenuPrimitive.RadioItem>
  );
}
