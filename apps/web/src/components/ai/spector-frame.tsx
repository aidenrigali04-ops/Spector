"use client";

import { Square, X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { SpectorMark } from "@/components/brand/logos";
import { Button, IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Reply } from "./asking";

/* The card what Spector says beside someone's work comes in, for whoever asked alone (Messages, Meetings). */

export function SpectorFrame({
  status,
  about,
  label,
  onStop,
  onDismiss,
  onDone,
  className,
  children,
  footer,
}: {
  status: Reply<object>["status"];
  /** What was asked. */
  about: string;
  /** What there is to scroll through, once it's there. */
  label?: string;
  onStop: () => void;
  onDismiss: () => void;
  /** Puts the keyboard back where it was asked from. */
  onDone: () => void;
  className?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const heading = useId();
  // The Stop button goes with the wait, and the keyboard with it if it's there.
  const onIt = useRef(false);
  useEffect(() => {
    if (status !== "asking" && onIt.current) onDone();
    onIt.current = false;
    // Only as an answer comes: not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);
  return (
    <section aria-labelledby={heading} className={cn("flex shrink-0 flex-col rounded-md border border-line-strong bg-paper shadow-button", className)}>
      <header className="flex shrink-0 items-center gap-2 pt-2 pr-2 pl-3">
        <SpectorMark size={16} />
        <h3 id={heading} className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
          Spector <span className="text-xs font-normal text-muted">Only you can see this</span>
        </h3>
        <IconButton
          label="Dismiss"
          size="sm"
          onClick={() => {
            onDismiss();
            onDone();
          }}
        >
          <X />
        </IconButton>
      </header>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-3 pb-2 text-sm leading-[1.55] text-ink" tabIndex={label ? 0 : undefined} role={label ? "group" : undefined} aria-label={label}>
        <p className="pb-1.5 break-words whitespace-pre-wrap text-muted">{about}</p>
        <div aria-live="polite" aria-busy={status === "asking"}>
          {children}
        </div>
      </div>
      {status === "asking" || footer ? (
        <footer className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 px-3 pb-2">
          {status === "asking" ? (
            <Button size="sm" onFocus={() => (onIt.current = true)} onBlur={(e) => e.relatedTarget && (onIt.current = false)} onClick={onStop}>
              <Square aria-hidden className="size-3 fill-current" /> Stop
            </Button>
          ) : null}
          {footer}
        </footer>
      ) : null}
    </section>
  );
}

/** Points that named nothing they rest on aren't shown: that there were some is. */
export const Dropped = ({ count, full = false, of = "point" }: { count: number; /** There are as many as are listed at once. */ full?: boolean; of?: "point" | "item" }) => (
  <>
    {count ? (
      <p className="text-xs text-muted">
        {count === 1 ? `One ${of} was` : `${count} ${of}s were`} left out: Spector couldn&apos;t show where {count === 1 ? "it comes" : "they come"} from.
      </p>
    ) : null}
    {full ? <p className="text-xs text-muted">That&apos;s as much as Spector lists at once, so there may be more.</p> : null}
  </>
);
