"use client";

import { clsx } from "clsx";
import { Check, ChevronDown, CircleAlert } from "lucide-react";
import { Select as RadixSelect } from "radix-ui";
import { useId, useState } from "react";

/*
 * Fields. Everything you type into shares one look: paper, a light edge, and on focus a blue
 * edge with a soft halo. Errors turn the edge red and say what to do, never just "invalid".
 * Inputs are 16px on phones so iOS doesn't zoom the page.
 */
export const fieldClass =
  "w-full rounded-md border border-line-strong bg-paper text-base text-ink shadow-xs transition-[border-color,box-shadow] duration-[var(--dur-fast)] outline-none placeholder:text-faint hover:border-[#c6ccd5] focus-visible:border-cta focus-visible:shadow-focus disabled:cursor-not-allowed disabled:bg-surface disabled:text-faint aria-invalid:border-danger aria-invalid:focus-visible:shadow-[0_0_0_1px_var(--danger),0_0_0_4px_rgb(196_29_58/0.14)] max-sm:text-doc";

/** A label, the control, and either a hint or an error under it. Wires the ids for you. */
export function Field({
  label,
  hint,
  error,
  optional,
  className,
  children,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  optional?: boolean;
  className?: string;
  /** Render the control with the ids this gives you. */
  children: (ids: { id: string; describedBy?: string; invalid: boolean }) => React.ReactNode;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  return (
    <div className={clsx("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
        {/* The space keeps it two words for a screen reader: "Email Optional", not "EmailOptional". */}
        {optional ? <span className="ml-0.5 font-normal text-muted"> Optional</span> : null}
      </label>
      {children({ id, describedBy: note ? noteId : undefined, invalid: Boolean(error) })}
      {note ? (
        <p
          id={noteId}
          className={clsx("flex items-start gap-1.5 text-xs", error ? "text-danger" : "text-muted")}
        >
          {error ? <CircleAlert aria-hidden className="mt-px size-3.5 shrink-0" /> : null}
          {note}
        </p>
      ) : null}
    </div>
  );
}

export type InputProps = React.ComponentProps<"input"> & {
  /** Marks the field as having an error (aria-invalid). Pair it with a message linked by aria-describedby. */
  invalid?: boolean;
  /** An icon or short text inside the field, before the value. */
  leading?: React.ReactNode;
  /** An icon, unit or button inside the field, after the value. */
  trailing?: React.ReactNode;
  inputSize?: "sm" | "md" | "lg";
};

const INPUT_SIZE = { sm: "h-7 px-2 text-sm", md: "h-8 px-2.5", lg: "h-10 px-3" } as const;

export function Input({
  leading,
  trailing,
  inputSize = "md",
  invalid,
  className,
  ...props
}: InputProps) {
  const input = (
    <input
      aria-invalid={invalid || props["aria-invalid"] || undefined}
      className={clsx(
        fieldClass,
        INPUT_SIZE[inputSize],
        leading && "pl-8",
        trailing && "pr-8",
        !leading && !trailing && className,
      )}
      {...props}
    />
  );
  if (!leading && !trailing) return input;
  return (
    <div className={clsx("relative", className)}>
      {leading ? (
        <span className="pointer-events-none absolute inset-y-0 left-0 flex w-8 items-center justify-center text-icon [&_svg]:size-4">
          {leading}
        </span>
      ) : null}
      {input}
      {trailing ? (
        <span className="absolute inset-y-0 right-0 flex min-w-8 items-center justify-center pr-1 text-muted [&_svg]:size-4">
          {trailing}
        </span>
      ) : null}
    </div>
  );
}

export function Textarea({
  className,
  invalid,
  ...props
}: React.ComponentProps<"textarea"> & { invalid?: boolean }) {
  return (
    <textarea
      aria-invalid={invalid || props["aria-invalid"] || undefined}
      className={clsx(fieldClass, "min-h-20 resize-y px-2.5 py-2 leading-[22px]", className)}
      {...props}
    />
  );
}

/** A dropdown for picking one of a short list. For long lists, use a searchable combobox instead. */
export function Select({
  value,
  onValueChange,
  options,
  placeholder = "Choose",
  id,
  invalid,
  disabled,
  autoFocus,
  className,
  "aria-describedby": describedBy,
  "aria-label": ariaLabel,
}: {
  value?: string;
  onValueChange?: (value: string) => void;
  options: Array<{
    value: string;
    label: React.ReactNode;
    hint?: React.ReactNode;
    disabled?: boolean;
  }>;
  placeholder?: string;
  id?: string;
  invalid?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
  "aria-describedby"?: string;
  "aria-label"?: string;
}) {
  return (
    <RadixSelect.Root value={value} onValueChange={onValueChange} disabled={disabled}>
      <RadixSelect.Trigger
        id={id}
        autoFocus={autoFocus}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        aria-label={ariaLabel}
        className={clsx(
          fieldClass,
          "flex h-8 items-center justify-between gap-2 px-2.5 text-left data-[placeholder]:text-muted data-[state=open]:border-cta data-[state=open]:shadow-focus",
          className,
        )}
      >
        <span className="truncate">
          {/* The label is written here: Radix copies it from the list only once the page is running, and the field was blank until then. */}
          <RadixSelect.Value placeholder={placeholder}>{options.find((o) => o.value === value)?.label}</RadixSelect.Value>
        </span>
        <RadixSelect.Icon>
          <ChevronDown aria-hidden className="size-4 text-icon" />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={4}
          className="z-[var(--z-float)] max-h-[var(--radix-select-content-available-height)] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg bg-card p-1 text-sm text-ink shadow-float animate-rise"
        >
          <RadixSelect.Viewport>
            {options.map((o) => (
              <RadixSelect.Item
                key={o.value}
                value={o.value}
                disabled={o.disabled}
                className="relative flex min-h-8 cursor-pointer items-center gap-2 rounded-md py-1.5 pr-8 pl-2 outline-none select-none data-[disabled]:cursor-default data-[disabled]:text-faint data-[highlighted]:bg-surface"
              >
                <span className="flex flex-col">
                  <RadixSelect.ItemText>{o.label}</RadixSelect.ItemText>
                  {o.hint ? <span className="text-xs text-muted">{o.hint}</span> : null}
                </span>
                <RadixSelect.ItemIndicator className="absolute right-2 text-cta">
                  <Check aria-hidden className="size-4" />
                </RadixSelect.ItemIndicator>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}

/**
 * A one-time code field: one real input (so paste, autofill from email and screen readers all
 * work) drawn as separate boxes, split 3 and 3 so a six-digit code is easy to check by eye.
 */
export function OtpField({
  length = 6,
  value,
  onChange,
  onComplete,
  invalid,
  disabled,
  autoFocus,
  id,
  name,
  "aria-label": ariaLabel = "One-time code",
  "aria-describedby": describedBy,
}: {
  length?: number;
  value: string;
  onChange: (value: string) => void;
  /** Called once all digits are in, so the form can submit itself. */
  onComplete?: (value: string) => void;
  invalid?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  id?: string;
  name?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
}) {
  const [focused, setFocused] = useState(false);
  const half = length % 2 === 0 ? length / 2 : -1;
  return (
    <div className="relative inline-flex items-center gap-2">
      {Array.from({ length }, (_, i) => {
        const char = value[i];
        const active =
          focused && (i === value.length || (value.length === length && i === length - 1));
        return (
          <span key={i} aria-hidden className="contents">
            {i === half ? <span className="h-px w-2.5 bg-line-strong" /> : null}
            <span
              className={clsx(
                "flex h-12 w-10 items-center justify-center rounded-md border bg-paper text-[22px] font-semibold text-ink tabular-nums shadow-xs transition-[border-color,box-shadow] duration-[var(--dur-fast)]",
                invalid
                  ? "border-danger"
                  : active
                    ? "border-cta shadow-focus"
                    : "border-line-strong",
                disabled && "bg-surface text-faint",
              )}
            >
              {char ?? (active ? <span className="h-5 w-[1.5px] bg-ink animate-caret" /> : null)}
            </span>
          </span>
        );
      })}
      <input
        id={id}
        name={name}
        value={value}
        onChange={(e) => {
          const next = e.target.value.replace(/\D/g, "").slice(0, length);
          onChange(next);
          if (next.length === length && value.length !== length) onComplete?.(next);
        }}
        onFocus={(e) => {
          setFocused(true);
          // Keep the caret at the end, so typing always fills the next box.
          const el = e.currentTarget;
          requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length));
        }}
        onBlur={() => setFocused(false)}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={length}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        spellCheck={false}
        className="absolute inset-0 h-full w-full cursor-text bg-transparent text-transparent caret-transparent opacity-0 outline-none selection:bg-transparent disabled:cursor-not-allowed"
      />
    </div>
  );
}
