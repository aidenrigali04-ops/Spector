import { clsx } from "clsx";
import type { ComponentProps } from "react";
import { FOCUS_RING } from "./scope";

/** Shared look of text fields: 10px radius, an edge at 3:1, red edge and aria-invalid on error. */
export const FIELD_CLASSES = clsx(
  "w-full rounded-control border border-input bg-card text-sm text-foreground placeholder:text-muted-foreground",
  "transition-colors hover:border-muted-foreground disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60",
  "aria-invalid:border-destructive aria-invalid:focus-visible:outline-destructive",
  FOCUS_RING,
);

export type InputProps = ComponentProps<"input"> & {
  /** Marks the field as having an error (aria-invalid). Pair it with a message linked by aria-describedby. */
  invalid?: boolean;
};

/** A single-line text field, 44px tall. Give it a <label> or an aria-label. */
export function Input({ invalid, className, ...props }: InputProps) {
  return (
    <input
      aria-invalid={invalid || props["aria-invalid"] || undefined}
      className={clsx(FIELD_CLASSES, "h-11 px-3", className)}
      {...props}
    />
  );
}
