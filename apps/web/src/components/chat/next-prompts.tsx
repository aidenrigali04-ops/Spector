"use client";

import { CornerDownRight } from "lucide-react";
import { FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";

/** The list, as a screen reader names it. */
export const NEXT_PROMPTS_LABEL = "Suggested next prompts";

/**
 * Next prompts under the latest answer: a list under a hairline, one full-width row each with a turn arrow, a
 * hairline between rows. A click or Enter sends the row as the member's next message. Nothing to suggest:
 * nothing rendered.
 */
export function NextPrompts({ suggestions, onPick }: { suggestions: readonly string[]; onPick: (text: string) => void }) {
  if (suggestions.length === 0) return null;
  return (
    <ul aria-label={NEXT_PROMPTS_LABEL} className="flex flex-col divide-y divide-line border-t border-line">
      {suggestions.map((s) => (
        <li key={s} className="min-w-0">
          <button
            type="button"
            onClick={() => onPick(s)}
            className={cn(
              "group/next flex min-h-12 w-full cursor-pointer items-start gap-2.5 rounded-md px-1 py-3 text-left text-md text-ink transition-colors duration-[var(--dur-fast)] hover:text-cta-ink",
              FOCUS_RING,
            )}
          >
            <CornerDownRight aria-hidden className="mt-1 size-4 shrink-0 text-icon transition-colors group-hover/next:text-cta-ink" />
            <span className="min-w-0 flex-1">{s}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
