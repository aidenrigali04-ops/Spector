"use client";

import { cn } from "@/lib/cn";
import { X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { buttonClasses } from "./button";
import { UI_SCOPE } from "./scope";

/**
 * A modal dialog, and the Sheet: the same dialog sliding in from an edge (the citation preview on a
 * phone; the slide becomes instant under reduced motion). Focus moves in on open, stays inside, and returns to the trigger on close or Escape.
 * Every dialog needs a DialogTitle; add a DialogDescription or pass aria-describedby={undefined}.
 */
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;
export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

function Overlay() {
  return (
    <DialogPrimitive.Overlay
      className={cn(UI_SCOPE, "fixed inset-0 z-50 bg-[rgb(12_18_26/0.32)] animate-[fade-in_150ms_ease-out]")}
    />
  );
}

function CloseButton() {
  return (
    <DialogPrimitive.Close
      aria-label="Close"
      className={buttonClasses({ variant: "ghost", size: "icon", className: "absolute top-3 right-3 text-muted-foreground" })}
    >
      <X aria-hidden />
    </DialogPrimitive.Close>
  );
}

type ContentProps = ComponentProps<typeof DialogPrimitive.Content> & {
  /** Show the × button in the corner. Default true. */
  showClose?: boolean;
  children?: ReactNode;
};

const PANEL = "fixed z-50 flex flex-col gap-4 border border-border bg-popover text-popover-foreground shadow-[0_12px_32px_rgb(12_18_26/0.12)] outline-hidden";

/** A centred dialog, up to 32rem wide, never wider than the screen less 2rem. */
export function DialogContent({ className, children, showClose = true, ...props }: ContentProps) {
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        className={cn(
          UI_SCOPE,
          PANEL,
          "top-1/2 left-1/2 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[14px] p-6",
          "animate-[fade-in_150ms_ease-out]",
          className,
        )}
        {...props}
      >
        {children}
        {showClose ? <CloseButton /> : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export type SheetSide = "right" | "bottom" | "left";

// Keyframes sheet-in-* live in globals.css; the global reduced-motion rule makes them instant.
const SIDES: Record<SheetSide, string> = {
  right: "inset-y-0 right-0 h-dvh w-full max-w-md border-y-0 border-r-0 animate-[sheet-in-right_220ms_cubic-bezier(0.2,0.8,0.2,1)]",
  left: "inset-y-0 left-0 h-dvh w-full max-w-md border-y-0 border-l-0 animate-[sheet-in-left_220ms_cubic-bezier(0.2,0.8,0.2,1)]",
  bottom:
    "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-[14px] border-x-0 border-b-0 animate-[sheet-in-bottom_220ms_cubic-bezier(0.2,0.8,0.2,1)]",
};

/** A dialog that slides in from its edge. `side` default right; use bottom on phones. */
export function SheetContent({ side = "right", className, children, showClose = true, ...props }: ContentProps & { side?: SheetSide }) {
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        data-side={side}
        className={cn(UI_SCOPE, PANEL, "overflow-y-auto p-6", SIDES[side], className)}
        {...props}
      >
        {children}
        {showClose ? <CloseButton /> : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1.5 pr-10", className)} {...props} />;
}

/**
 * Actions, in reading order at every width (stacked on phones, a right-aligned row from sm up), so
 * the visual order always matches the tab order. Put the safe action first and the main one last.
 */
export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-2 sm:flex-row sm:justify-end", className)} {...props} />;
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn("text-lg leading-7 font-medium tracking-headline", className)} {...props} />;
}

export function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn("text-sm leading-6 text-muted-foreground", className)} {...props} />;
}

export const SheetHeader = DialogHeader;
export const SheetFooter = DialogFooter;
export const SheetTitle = DialogTitle;
export const SheetDescription = DialogDescription;
