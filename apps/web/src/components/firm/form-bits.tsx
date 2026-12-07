import type { ReactNode } from "react";
import { FOCUS_RING } from "@/components/ui-classic/scope";
import { cn } from "@/lib/cn";

/** What a firm form's action answers: nothing, or an error, under `field` when it belongs to one. */
export type FormState = { error?: string; field?: string } | undefined;

/** A field's error, under it, linked by id. */
export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="text-small text-destructive">
      {children}
    </p>
  );
}

/** One option of a radio group: a 44px row with the name and, where it helps, a use line. */
export function RadioRow({
  name,
  value,
  label,
  use,
  defaultChecked,
}: {
  name: string;
  value: string;
  label: string;
  use?: string;
  defaultChecked?: boolean;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-control px-3 py-3 transition-colors hover:bg-accent">
      <input
        type="radio"
        name={name}
        value={value}
        defaultChecked={defaultChecked}
        className={cn("mt-0.5 size-4 shrink-0 accent-primary", FOCUS_RING)}
      />
      <span className="flex flex-col gap-1">
        <span className="text-small font-medium">{label}</span>
        {use ? <span className="text-caption text-muted-foreground">{use}</span> : null}
      </span>
    </label>
  );
}

/** A group's legend, sized like a field label. */
export const LEGEND = "mb-1 text-small font-medium";
export const LABEL = "text-small font-medium";
