"use client";

import { FOCUS_RING, Spinner } from "@/components/ui";
import { cn } from "@/lib/cn";
import { ArrowUp } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

/**
 * The send button, saying what it will do. Its words change as the sentence does, so it grows and shrinks to them
 * instead of jumping.
 */
export function SendButton({ words, ready, busy, describedBy }: { words: string; ready: boolean; busy: boolean; describedBy: string | undefined }) {
  const label = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = label.current;
    if (!el) return;
    const measure = () => setWidth(el.offsetWidth || null);
    measure();
    // The font can come after the first words are drawn.
    const seen = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    seen?.observe(el);
    return () => seen?.disconnect();
  }, [words]);
  return (
    <button
      type="submit"
      aria-disabled={!ready || undefined}
      aria-busy={busy || undefined}
      aria-describedby={describedBy}
      className={cn(
        "tap-target inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-cta pr-3.5 pl-5 text-base font-semibold whitespace-nowrap text-cta-fg shadow-button-primary transition-[background-color,color,transform] duration-[var(--dur-fast)] ease-out select-none hover:bg-cta-hover motion-safe:active:scale-[0.98]",
        // On a phone the longest words are set a little smaller; the narrowest has room for the arrow alone, and they are still said.
        "@max-[22rem]:gap-1.5 @max-[22rem]:pr-3 @max-[22rem]:pl-4 @max-[22rem]:text-sm @max-[19rem]:w-11 @max-[19rem]:px-0",
        "aria-disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:size-[18px] [&_svg]:shrink-0",
        FOCUS_RING,
        // Nothing to send: a solid quiet fill, not a faded blue. The reason is in aria-describedby.
        !ready && "bg-surface text-muted shadow-none hover:bg-surface",
      )}
    >
      <span style={{ width: width ?? undefined }} className="overflow-hidden transition-[width] duration-[280ms] ease-sheet @max-[19rem]:sr-only">
        <span ref={label} key={words} className="inline-block animate-fade">
          {words}
        </span>
      </span>
      {busy ? <Spinner className="size-[18px]" /> : <ArrowUp aria-hidden />}
    </button>
  );
}
