"use client";

import { cn } from "@/lib/cn";
import { X } from "lucide-react";
import type { ComponentProps, KeyboardEvent, ReactNode } from "react";
import { FOCUS_RING } from "./scope";

export type ChipProps = Omit<ComponentProps<"span">, "children"> & {
  /** The visible text, also used in the remove button's name ("Remove <label>"). */
  label: string;
  /** Shown before the label, e.g. a file icon. Hidden from screen readers. */
  icon?: ReactNode;
  /** When given, the chip shows a remove button that calls it. */
  onRemove?: () => void;
};

/**
 * A compact tag, e.g. an attached document. The remove button is a real button (Tab, then Enter or
 * Space), also answers Delete and Backspace, and has a 44 × 44px touch target.
 */
export function Chip({ label, icon, onRemove, className, ...props }: ChipProps) {
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      onRemove?.();
    }
  };
  return (
    <span
      className={cn(
        "inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-border bg-secondary pl-2.5 text-[13px] leading-5 text-secondary-foreground",
        onRemove ? "pr-0.5" : "pr-2.5",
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
      {onRemove ? (
        <button
          type="button"
          aria-label={`Remove ${label}`}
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
