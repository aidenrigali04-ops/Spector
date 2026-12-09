"use client";

import { FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";

/** The chips' list, as a screen reader names it. */
export const NEXT_PROMPTS_LABEL = "Suggested next prompts";

/**
 * Next prompts under the latest answer: one chip each (the composer's suggestion chip), a click or Enter sends it
 * as the member's next message. Nothing to suggest: nothing rendered.
 */
export function NextPrompts({ suggestions, onPick }: { suggestions: readonly string[]; onPick: (text: string) => void }) {
  if (suggestions.length === 0) return null;
  return (
    <ul aria-label={NEXT_PROMPTS_LABEL} className="flex flex-wrap gap-2">
      {suggestions.map((s) => (
        <li key={s} className="max-w-full">
          <button
            type="button"
            onClick={() => onPick(s)}
            className={cn(
              "tap-target min-h-9 max-w-full cursor-pointer rounded-full border border-line bg-card px-4 py-1.5 text-left text-sm text-ink transition-colors hover:bg-surface",
              FOCUS_RING,
            )}
          >
            {s}
          </button>
        </li>
      ))}
    </ul>
  );
}
