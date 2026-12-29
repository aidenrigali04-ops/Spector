"use client";

import { clsx } from "clsx";
import { X } from "lucide-react";
import { Dialog as RadixDialog, Popover as RadixPopover } from "radix-ui";
import { useInsertionEffect, useRef } from "react";

/*
 * Things that float above the page: menus, popovers, dialogs and sheets. They share one
 * surface (paper, the float shadow with its own hairline ring) so nothing floating ever looks
 * like it came from a different app.
 */

/** Shared classes for dropdown menus and popovers. */
export const floating =
  "z-[var(--z-float)] min-w-48 surface-menu p-1 text-sm animate-menu outline-none";

const menuItemBase =
  "flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm outline-none select-none data-[disabled]:cursor-default data-[disabled]:text-faint [&>svg]:size-4 [&>svg]:shrink-0";

export const menuItem = `${menuItemBase} text-ink data-[highlighted]:bg-surface [&>svg]:text-icon`;

/** A menu item that removes something: red, so it's never picked by accident. */
export const menuItemDanger = `${menuItemBase} text-danger data-[highlighted]:bg-danger-soft [&>svg]:text-danger`;

/** A group heading inside a menu. Sentence case and quiet. */
export const menuLabel = "px-2 pt-2 pb-1 text-xs font-medium text-muted";

export const menuSeparator = "divider -mx-1 my-1";

/** A popover: a small panel anchored to what opened it, for a quick form or detail. */
export function Popover({
  trigger,
  children,
  side = "bottom",
  align = "start",
  className,
  open,
  onOpenChange,
  label,
  onCloseAutoFocus,
}: {
  trigger: React.ReactNode;
  children: React.ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** What the panel is, for screen readers: it opens as a dialog. */
  label?: string;
  /** Where the keyboard goes as it closes, when it isn't back to the trigger: prevent it to keep focus elsewhere. */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  return (
    <RadixPopover.Root open={open} onOpenChange={onOpenChange}>
      <RadixPopover.Trigger asChild>{trigger}</RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          aria-label={label}
          onCloseAutoFocus={onCloseAutoFocus}
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          className={clsx(floating, "p-3", className)}
        >
          {children}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

/**
 * Radix gives the keyboard back to a trigger. Opened from code there's none, so it goes back to whatever had it, or
 * stays put when that's gone.
 */
function useGivesFocusBack(open: boolean | undefined, trigger: React.ReactNode, onCloseAutoFocus?: (event: Event) => void) {
  const opener = useRef<Element | null>(null);
  // Earlier than any other effect: a field inside may take the keyboard as it's put on the page.
  useInsertionEffect(() => {
    if (open) opener.current = document.activeElement;
  }, [open]);
  return (e: Event) => {
    onCloseAutoFocus?.(e);
    const back = opener.current;
    // Only when nothing else took it as this closed.
    if (trigger || e.defaultPrevented || document.activeElement !== document.body) return;
    if (!(back instanceof HTMLElement) || back === document.body || !back.isConnected) return;
    e.preventDefault();
    back.focus({ preventScroll: true });
  };
}

/**
 * A dialog asks one question or holds one short task. It has a title, a body, and a footer
 * band with the actions on the right: the main one last, so Enter and the eye land on it.
 */
export function Dialog({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  children,
  footer,
  width = 480,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onEscapeKeyDown,
  onPointerDownOutside,
  showClose = true,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
  /** Where the keyboard starts, when it isn't the first control: the main action, say. */
  onOpenAutoFocus?: (event: Event) => void;
  /** Where the keyboard goes when it closes, for a dialog opened from a menu that's gone. */
  onCloseAutoFocus?: (event: Event) => void;
  /** Escape and a click outside; prevent them to hold the dialog open while it works. */
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  onPointerDownOutside?: (event: Event) => void;
  /** The corner × button. Leave it off when the footer already says how to leave. */
  showClose?: boolean;
}) {
  const giveBack = useGivesFocusBack(open, trigger, onCloseAutoFocus);
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger> : null}
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-[var(--z-modal)] grid place-items-center overflow-y-auto bg-[rgb(14_20_34/0.32)] p-4 animate-fade">
          <RadixDialog.Content
            style={{ width: `min(${width}px, 100%)` }}
            className="relative rounded-lg bg-paper text-ink shadow-modal outline-none animate-pop"
            onOpenAutoFocus={onOpenAutoFocus}
            onCloseAutoFocus={giveBack}
            onEscapeKeyDown={onEscapeKeyDown}
            onPointerDownOutside={onPointerDownOutside}
            {...(description ? {} : { "aria-describedby": undefined })}
          >
            <div className="px-5 pt-5 pb-4">
              <RadixDialog.Title className="pr-8 text-lg font-semibold">{title}</RadixDialog.Title>
              {description ? (
                <RadixDialog.Description className="mt-1 text-sm text-muted">
                  {description}
                </RadixDialog.Description>
              ) : null}
              {children ? <div className="mt-4">{children}</div> : null}
            </div>
            {footer ? (
              <div className="flex items-center justify-end gap-2 rounded-b-lg border-t border-line bg-surface/60 px-5 py-3">
                {footer}
              </div>
            ) : null}
            {showClose ? (
              <RadixDialog.Close
                aria-label="Close"
                className="absolute top-4 right-4 inline-flex size-7 items-center justify-center rounded-md text-icon hover:bg-surface hover:text-ink"
              >
                <X aria-hidden className="size-4" />
              </RadixDialog.Close>
            ) : null}
          </RadixDialog.Content>
        </RadixDialog.Overlay>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/** A sheet: a tall panel from the right for a record or a longer form, floating on the desk like paper. */
export function Sheet({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  children,
  footer,
  width = 440,
  onEscapeKeyDown,
  onCloseAutoFocus,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
  /** Esc closes the sheet unless this prevents it (a list open inside it closes first). */
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  /** Where focus goes when it closes; by default, back to the trigger, or to what had it when it was opened from code. */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const giveBack = useGivesFocusBack(open, trigger, onCloseAutoFocus);
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger> : null}
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-[var(--z-modal)] bg-[rgb(14_20_34/0.18)] animate-fade" />
        <RadixDialog.Content
          style={{ width: `min(${width}px, calc(100vw - 16px))` }}
          className="fixed inset-y-2 right-2 z-[var(--z-modal)] flex flex-col rounded-lg bg-paper text-ink shadow-modal outline-none animate-sheet"
          onEscapeKeyDown={onEscapeKeyDown}
          onCloseAutoFocus={giveBack}
          {...(description ? {} : { "aria-describedby": undefined })}
        >
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <RadixDialog.Title className="text-lg font-semibold">{title}</RadixDialog.Title>
              {description ? (
                // A div, not Radix's <p>, so a description may hold a list (Import's steps).
                <RadixDialog.Description asChild>
                  <div className="mt-0.5 text-sm text-muted">{description}</div>
                </RadixDialog.Description>
              ) : null}
            </div>
            <RadixDialog.Close
              aria-label="Close"
              className="-mr-1.5 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-icon hover:bg-surface hover:text-ink"
            >
              <X aria-hidden className="size-4" />
            </RadixDialog.Close>
          </div>
          <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? (
            <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
              {footer}
            </div>
          ) : null}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export const DialogClose = RadixDialog.Close;
