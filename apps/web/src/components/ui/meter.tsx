import { cn } from "@/lib/cn";

/**
 * A label and four pips, e.g. "Speed ●●●●" in the mode menu. The pips are decorative; screen readers
 * hear "Speed 4 of 4".
 */
export function Meter({
  label,
  value,
  max = 4,
  className,
}: {
  label: string;
  value: number;
  max?: number;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs text-muted", className)}>
      {label}
      <span aria-hidden className="flex gap-1">
        {Array.from({ length: max }, (_, i) => (
          // Pip geometry (6 × 10px), not spacing.
          <span
            key={i}
            className={cn("h-1.5 w-2.5 rounded-full", i < value ? "bg-cta" : "bg-line-strong")}
          />
        ))}
      </span>
      <span className="sr-only">
        {value} of {max}
      </span>
    </span>
  );
}

/**
 * One thin bar in equal segments, e.g. one per citation in document order, each in its own colour class
 * (`tone`); a segment with no tone shows the track. Read as one image: `label` says what the bar shows.
 */
export function SegmentedBar({
  segments,
  label,
  className,
}: {
  segments: readonly { key: string; tone?: string }[];
  label: string;
  className?: string;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className={cn(
        "flex h-1.5 w-full overflow-hidden rounded-full",
        segments.length > 40 ? "gap-px" : "gap-0.5",
        className,
      )}
    >
      {segments.map((s) => (
        <span
          key={s.key}
          className={cn(
            "h-full min-w-0 flex-1 transition-colors motion-reduce:transition-none",
            s.tone ?? "bg-line-strong",
          )}
        />
      ))}
    </div>
  );
}
