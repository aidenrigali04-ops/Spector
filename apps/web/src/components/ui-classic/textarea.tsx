import { cn } from "@/lib/cn";
import type { ComponentProps } from "react";
import { FIELD_CLASSES } from "./input";

export type TextareaProps = ComponentProps<"textarea"> & {
  /** Marks the field as having an error (aria-invalid). Pair it with a message linked by aria-describedby. */
  invalid?: boolean;
};

/** A multi-line text field. Give it a <label> or an aria-label. */
export function Textarea({ invalid, className, rows = 4, ...props }: TextareaProps) {
  return (
    <textarea
      rows={rows}
      aria-invalid={invalid || props["aria-invalid"] || undefined}
      className={cn(FIELD_CLASSES, "min-h-20 px-3 py-2.5 leading-6", className)}
      {...props}
    />
  );
}
