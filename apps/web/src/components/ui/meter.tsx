import { cn } from "@/lib/cn";

/**
 * A label and four pips, e.g. "Speed ●●●●" in the mode menu. The pips are decorative; screen readers
 * hear "Speed 4 of 4".
 */
export function Meter({ label, value, max = 4, className }: { label: string; value: number; max?: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-caption text-muted-foreground", className)}>
      {label}
      <span aria-hidden className="flex gap-1">
        {Array.from({ length: max }, (_, i) => (
          // Pip geometry (6 × 10px), not spacing.
          <span key={i} className={cn("h-1.5 w-2.5 rounded-full", i < value ? "bg-primary" : "bg-border")} />
        ))}
      </span>
      <span className="sr-only">
        {value} of {max}
      </span>
    </span>
  );
}
