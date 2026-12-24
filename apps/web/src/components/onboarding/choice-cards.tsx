"use client";

import { clsx } from "clsx";
import { RadioGroup } from "radix-ui";
import type { ReactNode } from "react";

/**
 * One choice from a few, as cards: a large target with a label and a line under it. Arrow keys move between them
 * (Radix radio group). Selected means blue, as everywhere.
 */
export function ChoiceCards<T extends string>({
  label,
  value,
  onChange,
  options,
  columns = 1,
  error,
  errorId,
}: {
  label: string;
  value: T | null;
  onChange: (value: T) => void;
  options: readonly { id: T; label: string; hint?: ReactNode }[];
  columns?: 1 | 2 | 3;
  error?: string;
  errorId?: string;
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-sm font-medium text-ink">{label}</legend>
      <RadioGroup.Root
        value={value ?? ""}
        onValueChange={(v) => onChange(v as T)}
        aria-label={label}
        aria-describedby={error ? errorId : undefined}
        className={clsx("grid gap-2", columns === 2 && "sm:grid-cols-2", columns === 3 && "sm:grid-cols-3")}
      >
        {options.map((o) => (
          <RadioGroup.Item
            key={o.id}
            value={o.id}
            className={clsx(
              "group flex cursor-pointer gap-3 rounded-xl border bg-paper px-3.5 py-3 text-left shadow-xs",
              "transition-colors duration-[var(--dur-fast)] hover:border-line-strong",
              "data-[state=checked]:border-cta data-[state=checked]:bg-cta-soft",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
              o.hint ? "min-h-14 items-start" : "min-h-12 items-center",
              error ? "border-danger" : "border-line",
            )}
          >
            <span
              aria-hidden
              className={clsx("inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-line-strong bg-paper group-data-[state=checked]:border-cta group-data-[state=checked]:bg-cta", o.hint ? "mt-0.5" : null)}
            >
              <span className="size-1.5 rounded-full bg-white opacity-0 group-data-[state=checked]:opacity-100" />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm font-medium text-ink">{o.label}</span>
              {o.hint ? <span className="text-xs text-muted">{o.hint}</span> : null}
            </span>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
      {error ? (
        <p id={errorId} className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
