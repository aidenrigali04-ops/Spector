import { clsx } from "clsx";

/*
 * Tables are for scanning many records: a quiet header, hairline rows, numbers right-aligned in
 * tabular figures, and a row hover so the eye can follow a line across. No zebra stripes.
 */
export function Table({ className, label, children }: { className?: string; /** The table's name, for a screen reader. */ label?: string; children: React.ReactNode }) {
  return (
    <div className={clsx("scroll-quiet w-full overflow-x-auto", className)}>
      <table aria-label={label} className="w-full border-separate border-spacing-0 text-sm">{children}</table>
    </div>
  );
}

export function THead({ children }: { children: React.ReactNode }) {
  return <thead className="sticky top-0 z-[var(--z-sticky)] bg-paper">{children}</thead>;
}

export function TBody({ children }: { children: React.ReactNode }) {
  return <tbody className="[&>tr:hover>td]:bg-surface/70">{children}</tbody>;
}

export function TH({
  children,
  align = "left",
  className,
  ...props
}: React.ComponentProps<"th"> & { align?: "left" | "right" | "center" }) {
  return (
    <th
      scope="col"
      className={clsx(
        "h-8 border-b border-line px-3 text-xs font-medium whitespace-nowrap text-muted first:pl-4 last:pr-4",
        align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left",
        className,
      )}
      {...props}
    >
      {children}
    </th>
  );
}

export function TD({
  children,
  align = "left",
  numeric,
  className,
  ...props
}: React.ComponentProps<"td"> & { align?: "left" | "right" | "center"; numeric?: boolean }) {
  return (
    <td
      className={clsx(
        "h-10 border-b border-line px-3 text-ink transition-colors duration-[var(--dur-fast)] first:pl-4 last:pr-4",
        (numeric || align === "right") && "text-right tabular-nums",
        align === "center" && "text-center",
        className,
      )}
      {...props}
    >
      {children}
    </td>
  );
}
