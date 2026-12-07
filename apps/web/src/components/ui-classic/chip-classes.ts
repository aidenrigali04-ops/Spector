import { cn } from "@/lib/cn";

/**
 * The one pill shape: chips, filters and view toggles all share it (28px high, full radius, 12px sides,
 * small text, a hairline border). Give icons inside it `size-3.5`.
 */
export const PILL_BASE = "inline-flex h-7 max-w-full items-center gap-1 rounded-full border px-3 text-small";

/**
 * A pill that is a filter or a view toggle (put it on a button with aria-pressed). The selected one
 * is told by more than colour: a blue border, medium weight, and the caller adds a check icon.
 */
export function pillClasses({ selected = false }: { selected?: boolean } = {}) {
  return cn(
    PILL_BASE,
    selected
      ? "border-primary bg-accent font-medium text-foreground"
      : "border-border bg-card font-normal text-muted-foreground hover:bg-accent hover:text-foreground",
  );
}
