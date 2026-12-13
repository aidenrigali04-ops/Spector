"use client";

import type { CitationView } from "@spector/core";
import { clsx } from "clsx";
import { CircleDashed, PanelRight } from "lucide-react";
import { Popover } from "radix-ui";
import { useRef, useState } from "react";
import { CheckList } from "./check-list";
import { BADGE_UI, TrustBadge } from "./trust-badge";

/** "Palsgraf v. Long Island R.R. Co., 248 N.Y. 339, 344" → "Palsgraf, 248 N.Y. at 344" */
export function shortCite(raw: string): string {
  const m = /^(.+?)\sv\.\s.+?,\s(\d+)\s(.+?)\s(\d+)(?:,\s(\d+))?/.exec(raw);
  if (!m) return raw;
  const [, party, vol, reporter, page, pin] = m;
  return pin ? `${party}, ${vol} ${reporter} at ${pin}` : `${party}, ${vol} ${reporter} ${page}`;
}

/**
 * Inline citation with its trust status (UI-PLAN.md §6). Hover or focus shows the six checks;
 * tap works the same on touch. "Open in panel" shows the source passage in the live panel.
 */
export function CitationChip({
  citation,
  onOpen,
}: {
  citation: CitationView;
  onOpen?: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const ui = citation.badge ? BADGE_UI[citation.badge] : null;
  const Icon = ui?.Icon ?? CircleDashed;

  const hoverOpen = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(true), 250);
  };
  const hoverClose = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), 200);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        onPointerEnter={hoverOpen}
        onPointerLeave={hoverClose}
        className={clsx(
          "inline-flex max-w-full items-baseline gap-1 rounded-full px-2 align-baseline font-sans text-[13px] font-medium leading-6",
          "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
          ui?.className ?? "bg-surface-2 text-muted",
        )}
      >
        <Icon aria-hidden className="size-3.5 shrink-0 translate-y-0.5" strokeWidth={2.25} />
        <span className="truncate">{shortCite(citation.rawText)}</span>
        <span className="sr-only">, {ui?.label ?? "checking"}. Show checks.</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={16}
          onPointerEnter={hoverOpen}
          onPointerLeave={hoverClose}
          className="z-50 max-h-[var(--radix-popover-content-available-height)] w-[min(380px,calc(100vw-32px))] overflow-y-auto rounded-lg border border-line bg-surface p-4 text-text shadow-lg data-[state=open]:animate-[fade-in_150ms_ease-out]"
        >
          <div className="mb-3 flex items-start justify-between gap-3">
            <p className="font-serif text-[15px] leading-snug">{citation.rawText}</p>
            {citation.badge ? <TrustBadge badge={citation.badge} className="shrink-0" /> : null}
          </div>
          <CheckList citation={citation} dense />
          {onOpen ? (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpen(citation.id);
              }}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-accent hover:bg-surface-2"
            >
              <PanelRight aria-hidden className="size-4" />
              Open in panel
            </button>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
