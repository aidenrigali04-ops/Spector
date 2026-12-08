import { cn } from "@/lib/cn";
import type { ReactNode } from "react";

/*
 * The one layout every inner page shares, under the frame's header (which carries the page's only h1).
 * PageBody is the container: it fills and scrolls the main area, holds content up to 1100px, with 16px
 * side padding on a phone and 24px from 640px, 24px above (32px from 640px) and 48px below, and 24px
 * between sections. PageIntro is the page's first row: a one-line description on the left and the
 * primary action on the right, never the title again.
 */

/** The shared content width (geometry, not a spacing step). */
export const PAGE_MAX_WIDTH = "max-w-[1100px]";

/**
 * An inner page's container. It is a size container, so what is inside lays out by the space the
 * frame gives it (the sidebar and preview panel take part of the window), not by the window.
 */
export function PageBody({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      data-page-body=""
      className="@container flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-y-auto"
    >
      <div
        className={cn(
          "mx-auto flex w-full min-w-0 flex-col gap-6 px-4 pt-6 pb-12 sm:px-6 sm:pt-8",
          PAGE_MAX_WIDTH,
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** The page's first row: what the page is for, and its one primary action on the right. */
export function PageIntro({ description, action }: { description: ReactNode; action?: ReactNode }) {
  return (
    <header
      data-page-intro=""
      className="flex min-h-10 flex-col gap-4 @xl:flex-row @xl:items-center @xl:justify-between"
    >
      <p className="min-w-0 text-sm text-muted">{description}</p>
      {action ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 self-start @xl:self-auto">
          {action}
        </div>
      ) : null}
    </header>
  );
}
