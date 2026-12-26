"use client";

import { clsx } from "clsx";
import { Check, Minus } from "lucide-react";
import { Checkbox as RadixCheckbox, RadioGroup, Switch as RadixSwitch, ToggleGroup } from "radix-ui";

/*
 * Choices. Checkboxes and switches keep the system's sharp corners; radio buttons stay round
 * because a square radio reads as a checkbox. Selected always means blue.
 */

export function Checkbox({
  checked,
  onCheckedChange,
  className,
  ...props
}: Omit<React.ComponentProps<typeof RadixCheckbox.Root>, "checked" | "onCheckedChange"> & {
  checked: boolean | "indeterminate";
  onCheckedChange?: (checked: boolean | "indeterminate") => void;
}) {
  return (
    <RadixCheckbox.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      className={clsx(
        "peer inline-flex size-4 shrink-0 items-center justify-center rounded-xs border border-line-strong bg-paper shadow-xs transition-colors duration-[var(--dur-fast)] hover:border-[#b9c0cb] disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-cta data-[state=checked]:bg-cta data-[state=indeterminate]:border-cta data-[state=indeterminate]:bg-cta",
        className,
      )}
      {...props}
    >
      <RadixCheckbox.Indicator className="text-white">
        {checked === "indeterminate" ? <Minus aria-hidden className="size-3" strokeWidth={3} /> : <Check aria-hidden className="size-3" strokeWidth={3} />}
      </RadixCheckbox.Indicator>
    </RadixCheckbox.Root>
  );
}

export function Switch({ className, ...props }: React.ComponentProps<typeof RadixSwitch.Root>) {
  return (
    <RadixSwitch.Root
      className={clsx(
        "group inline-flex h-[18px] w-8 shrink-0 items-center rounded-sm border border-transparent bg-switch-off p-px transition-colors duration-[var(--dur)] hover:bg-[#bcc2cc] disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-cta data-[state=checked]:hover:bg-cta-hover",
        className,
      )}
      {...props}
    >
      <RadixSwitch.Thumb className="block size-[14px] rounded-xs bg-white shadow-[0_1px_2px_rgb(14_20_34/0.2)] transition-transform duration-[var(--dur)] ease-out data-[state=checked]:translate-x-[14px]" />
    </RadixSwitch.Root>
  );
}

export function Radios({
  value,
  onValueChange,
  options,
  name,
  className,
  "aria-label": ariaLabel,
}: {
  value?: string;
  onValueChange?: (value: string) => void;
  options: Array<{ value: string; label: React.ReactNode; hint?: React.ReactNode; disabled?: boolean }>;
  name?: string;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <RadioGroup.Root value={value} onValueChange={onValueChange} name={name} aria-label={ariaLabel} className={clsx("flex flex-col gap-2.5", className)}>
      {options.map((o) => (
        // An option that can't be picked fades its circle, not its words: the hint says why.
        <label key={o.value} className={clsx("flex items-start gap-2.5", o.disabled ? "cursor-not-allowed" : "cursor-pointer")}>
          <RadioGroup.Item
            value={o.value}
            disabled={o.disabled}
            className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-line-strong bg-paper shadow-xs transition-colors duration-[var(--dur-fast)] hover:border-[#b9c0cb] disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-cta data-[state=checked]:bg-cta"
          >
            <RadioGroup.Indicator className="size-1.5 rounded-full bg-white" />
          </RadioGroup.Item>
          <span className="flex flex-col">
            <span className={clsx("text-sm", o.disabled ? "text-muted" : "text-ink")}>{o.label}</span>
            {o.hint ? <span className="text-xs text-muted">{o.hint}</span> : null}
          </span>
        </label>
      ))}
    </RadioGroup.Root>
  );
}

/** A segmented control: two to five views of the same thing, such as Day, Week and Month. */
export function Segmented<T extends string>({
  value,
  onValueChange,
  options,
  size = "md",
  fill = false,
  className,
  "aria-label": ariaLabel,
}: {
  value: T;
  onValueChange: (value: T) => void;
  options: Array<{ value: T; label: React.ReactNode }>;
  size?: "sm" | "md";
  /** Stretch to the container's width, with the options sharing it equally. */
  fill?: boolean;
  className?: string;
  "aria-label": string;
}) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(v) => v && onValueChange(v as T)}
      aria-label={ariaLabel}
      className={clsx("items-center gap-px rounded-md bg-surface-strong/70 p-0.5", fill ? "flex w-full" : "inline-flex w-fit", className)}
    >
      {options.map((o) => (
        <ToggleGroup.Item
          key={o.value}
          value={o.value}
          className={clsx(
            "inline-flex items-center justify-center gap-1.5 rounded-sm font-medium text-muted transition-[color,background-color,box-shadow] duration-[var(--dur-fast)] hover:text-ink data-[state=on]:bg-paper data-[state=on]:text-ink data-[state=on]:shadow-[0_1px_2px_rgb(14_20_34/0.08),0_0_0_0.5px_rgb(14_20_34/0.08)] [&_svg]:size-3.5",
            size === "md" ? "h-7 px-3 text-sm" : "h-6 px-2 text-xs",
            fill && "flex-1",
          )}
        >
          {o.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
