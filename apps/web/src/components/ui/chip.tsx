"use client";

import { cn } from "@/lib/cn";
import { X } from "lucide-react";
import type { ComponentProps, KeyboardEvent, ReactNode, Ref } from "react";
import { PILL_BASE } from "./chip-classes";
import { FOCUS_RING } from "./scope";

// The pill classes live in a plain module, so a server module can call `pillClasses` too.
export { PILL_BASE, pillClasses } from "./chip-classes";

export type ChipProps = Omit<ComponentProps<"span">, "children"> & {
  /** The visible text, also used in the remove button's name ("Remove <label>"). */
  label: string;
  /** Shown after the label and never truncated, e.g. a file's size; a long label is cut instead. */
  detail?: string;
  /** Shown before the label, e.g. a file icon. Hidden from screen readers. */
  icon?: ReactNode;
  /** When given, the chip shows a remove button that calls it. */
  onRemove?: () => void;
  /** The remove button's name when it should differ from "Remove <label>", e.g. "Remove brief.pdf" for "brief.pdf · 2 MB". */
  removeLabel?: string;
  /** A ref to the remove button, e.g. to move focus between chips. */
  removeRef?: Ref<HTMLButtonElement>;
};

/**
 * A compact tag, e.g. an attached document. The remove button is a real button (Tab, then Enter or
 * Space), also answers Delete and Backspace, and has a 44 × 44px touch target.
 */
export function Chip({ label, detail, icon, onRemove, removeLabel, removeRef, className, ...props }: ChipProps) {
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      onRemove?.();
    }
  };
  return (
    <span
      className={cn(
        PILL_BASE,
        "border-border bg-secondary text-secondary-foreground",
        onRemove && "pr-1",
        className,
      )}
      {...props}
    >
      {icon ? (
        <span aria-hidden className="flex shrink-0 text-muted-foreground [&_svg]:size-3.5">
          {icon}
        </span>
      ) : null}
      <span className="truncate">{label}</span>
      {/* The leading space is trimmed by the flex layout but keeps the text readable as one string. */}
      {detail ? <span className="shrink-0 text-muted-foreground">{` · ${detail}`}</span> : null}
      {onRemove ? (
        <button
          ref={removeRef}
          type="button"
          aria-label={removeLabel ?? `Remove ${label}`}
          onClick={onRemove}
          onKeyDown={onKeyDown}
          className={cn(
            "tap-target inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground",
            "transition-colors hover:bg-accent hover:text-foreground",
            FOCUS_RING,
            "focus-visible:outline-offset-0",
          )}
        >
          <X aria-hidden className="size-3.5" />
        </button>
      ) : null}
    </span>
  );
}
