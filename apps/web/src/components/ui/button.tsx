"use client";

import { clsx } from "clsx";
import { Slot } from "radix-ui";
import { Tip } from "./tip";

/**
 * Buttons come in a few kinds and no others:
 *  - primary: blue, for the one thing to do next. At most one per view.
 *  - secondary: paper with an edge, for the other choices.
 *  - ghost: no fill until hovered, for tools and quiet actions.
 *  - danger: a secondary button in red, for removing something.
 *  - destructive: solid red, only inside the dialog that confirms a removal.
 *  - link: text that acts, inline with other text.
 * Ink never fills a button.
 */
const VARIANT = {
  primary: "bg-cta text-cta-fg shadow-button-primary hover:bg-cta-hover active:bg-cta-press",
  secondary:
    "border border-line-strong bg-card text-ink shadow-button hover:bg-surface active:bg-surface-strong",
  ghost: "text-ink-2 hover:bg-surface active:bg-surface-strong",
  danger:
    "border border-line-strong bg-card text-danger shadow-button hover:bg-danger-soft active:bg-danger-soft active:brightness-95",
  destructive: "bg-danger-fill text-white shadow-button hover:bg-danger-fill-hover active:bg-danger-fill-press",
  link: "h-auto! px-0! text-cta-ink underline-offset-[3px] hover:underline",
} as const;

const SIZE = {
  xs: "h-6 gap-1 px-2 text-xs [&_svg]:size-3",
  sm: "h-7 gap-1.5 px-2.5 text-sm [&_svg]:size-3.5",
  md: "h-8 gap-2 px-3 text-sm [&_svg]:size-3.5",
  lg: "h-10 gap-2 px-4 text-base [&_svg]:size-4",
  /** Square, for an icon alone: give it an aria-label (or use IconButton, which adds the tooltip). */
  icon: "size-8 [&_svg]:size-4",
} as const;

export type ButtonVariant = keyof typeof VARIANT;
export type ButtonSize = keyof typeof SIZE;

export function buttonClass(variant: ButtonVariant = "secondary", size: ButtonSize = "md") {
  return clsx(
    "relative inline-flex shrink-0 items-center justify-center rounded-md font-medium whitespace-nowrap transition-[background-color,border-color,color,box-shadow,transform] duration-[var(--dur-fast)] ease-out select-none motion-safe:active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 aria-busy:pointer-events-none [&_svg]:shrink-0",
    VARIANT[variant],
    SIZE[size],
  );
}

export type ButtonProps = React.ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner in place of the label, keeps the button's width, and blocks a second press. */
  loading?: boolean;
  /** Renders the single child (a Next.js Link, say) with the button's look instead of a <button>. */
  asChild?: boolean;
};

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  asChild = false,
  className,
  type = "button",
  children,
  ...props
}: ButtonProps) {
  if (asChild) {
    return (
      <Slot.Root className={clsx(buttonClass(variant, size), className)} {...props}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button
      type={type}
      aria-busy={loading || undefined}
      className={clsx(buttonClass(variant, size), className)}
      {...props}
    >
      {loading ? (
        <>
          {/* See-through rather than invisible: visibility: hidden would take the button's name away from a screen reader. */}
          <span className="inline-flex items-center gap-[inherit] opacity-0">{children}</span>
          <span className="absolute inset-0 flex items-center justify-center">
            <Spinner />
          </span>
        </>
      ) : (
        children
      )}
    </button>
  );
}

/** A small ring that turns while something is working. It takes the text color. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={clsx(
        "inline-block size-3.5 animate-spin rounded-full border-[1.5px] border-current border-r-transparent",
        className,
      )}
    />
  );
}

type IconButtonProps = React.ComponentProps<"button"> & {
  /** Both the accessible name and the tooltip, so the two never drift apart. */
  label: string;
  shortcut?: string;
  side?: "top" | "bottom" | "left" | "right";
  size?: "xs" | "sm" | "md";
  variant?: "ghost" | "secondary";
};

const ICON_SIZE = {
  xs: "size-6 [&_svg]:size-3.5",
  sm: "size-7 [&_svg]:size-4",
  md: "size-8 [&_svg]:size-4",
} as const;

/** An icon-only button. */
export function IconButton({
  label,
  shortcut,
  side,
  size = "md",
  variant = "ghost",
  className,
  type = "button",
  children,
  ...props
}: IconButtonProps) {
  return (
    <Tip label={label} shortcut={shortcut} side={side}>
      <button
        type={type}
        aria-label={label}
        className={clsx(
          "inline-flex shrink-0 items-center justify-center rounded-full text-icon transition-[background-color,color,transform] duration-[var(--dur-fast)] ease-out motion-safe:active:scale-[0.98] hover:text-ink disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-surface-strong aria-pressed:text-ink data-[state=open]:bg-surface data-[state=open]:text-ink [&_svg]:shrink-0",
          variant === "ghost"
            ? "hover:bg-surface active:bg-surface-strong"
            : "border border-line-strong bg-card shadow-button hover:bg-surface",
          ICON_SIZE[size],
          className,
        )}
        {...props}
      >
        {children}
      </button>
    </Tip>
  );
}
