"use client";

import { useAppHref } from "@/components/shell/app-href";
import { FOCUS_RING, Spinner } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Card, CardRow } from "@/lib/smart/card";
import type { SmartChip } from "@/lib/smart/chips";
import { ArrowUpRight, Check, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Popover } from "radix-ui";
import type { ReactNode, Ref } from "react";
import { useAnchor, type AnchorProps } from "./anchor";
import { FLOAT } from "./at-list";

const ROW = cn("flex h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-left transition-colors duration-[var(--dur-fast)] hover:bg-surface focus-visible:bg-surface", FOCUS_RING, "focus-visible:outline-offset-0");
const QUIET = cn("tap-target inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors duration-[var(--dur-fast)] hover:bg-surface", FOCUS_RING, "focus-visible:outline-offset-0");
const outside = (href: string) => /^https?:/.test(href);

/**
 * What a chip is, opened at the chip: who or what, what's wrong with it, and what it could be instead. Opened with a
 * press, the text keeps the focus, so going on typing closes it; opened from the keyboard, it takes it.
 */
export function ChipCard({
  card,
  chip,
  place,
  rectAt,
  box,
  chipElement,
  takesFocus,
  face,
  contentRef,
  onPick,
  onText,
  onRemove,
  onClose,
}: AnchorProps & {
  card: Card;
  chip: SmartChip;
  /** The chip itself: pressing it again closes the card through the chip, not through the press outside. */
  chipElement: () => HTMLElement | null;
  takesFocus: boolean;
  face: (chip: SmartChip, size: number) => ReactNode;
  contentRef: Ref<HTMLDivElement>;
  onPick: (row: CardRow) => void;
  onText: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const anchor = useAnchor({ place, rectAt, box });
  const appHref = useAppHref();
  return (
    <Popover.Root open>
      <Popover.Anchor virtualRef={anchor} />
      <Popover.Portal>
        <Popover.Content
          ref={contentRef}
          aria-label={card.title}
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          onOpenAutoFocus={(e) => (takesFocus ? undefined : e.preventDefault())}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onEscapeKeyDown={onClose}
          onInteractOutside={(e) => {
            if (chipElement()?.contains(e.target as Node)) return;
            onClose();
          }}
          className={cn(FLOAT, "w-[344px] max-w-[calc(100vw-1.5rem)]")}
        >
          <div className="flex items-start gap-3 p-3">
            {face(chip, 34)}
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold break-words text-ink">{card.title}</p>
              {card.about ? <p className={cn("text-sm break-words", card.tone === "problem" ? "text-danger" : card.tone === "warn" ? "text-warn" : "text-muted")}>{card.about}</p> : null}
            </div>
            {card.loading ? <Spinner className="mt-1 size-4 shrink-0 text-muted" /> : null}
          </div>
          {card.rows.length > 0 ? (
            <div className="pt-1">
              {card.heading ? <p className="px-3 py-1 text-xs font-medium text-muted">{card.heading}</p> : null}
              <ul className="scroll-quiet max-h-64 overflow-y-auto">
                {card.rows.map((row) => (
                  <li key={row.key}>
                    <button type="button" aria-current={row.on || undefined} onClick={() => onPick(row)} className={ROW}>
                      {row.face ? face(row.face, 24) : null}
                      <span className="min-w-0 flex-1 truncate text-base text-ink">{row.label}</span>
                      {row.note ? <span className="max-w-[45%] shrink-0 truncate text-sm text-muted">{row.note}</span> : null}
                      {row.on ? <Check aria-label="Chosen" className="size-4 shrink-0 text-cta-ink" /> : row.act.do === "swap" ? null : <ChevronRight aria-hidden className="size-4 shrink-0 text-icon" />}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="mt-1.5 flex items-center gap-1 rounded-lg bg-surface/60 p-1">
            {chip.raw ? (
              <button type="button" onClick={onText} className={cn(QUIET, "text-ink-2 hover:text-ink")}>
                Plain text
              </button>
            ) : null}
            <button type="button" onClick={onRemove} className={cn(QUIET, "text-ink-2 hover:text-ink")}>
              Remove
            </button>
            {card.open ? (
              outside(card.open.href) ? (
                <a href={card.open.href} target="_blank" rel="noreferrer" className={cn(QUIET, "ml-auto text-cta-ink")}>
                  {card.open.label}
                  <ArrowUpRight aria-hidden className="size-3.5" />
                </a>
              ) : (
                <Link href={appHref(card.open.href)} target="_blank" className={cn(QUIET, "ml-auto text-cta-ink")}>
                  {card.open.label}
                  <ArrowUpRight aria-hidden className="size-3.5" />
                </Link>
              )
            ) : null}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
