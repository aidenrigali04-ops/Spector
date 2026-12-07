import type { LucideIcon } from "lucide-react";
import { Suspense, type ReactNode } from "react";
import { PageBody } from "@/components/shell/page-body";
import { Card } from "@/components/ui-classic/card";
import { Skeleton } from "@/components/ui-classic/skeleton";
import { cn } from "@/lib/cn";
import { FOCUS_RING } from "@/components/ui-classic/scope";
import { RetryButton } from "./retry-button";

/** A firm screen while it loads: what is loading, and three rows' worth of skeleton. */
export function FirmLoading({ line }: { line: string }) {
  return (
    <PageBody>
      <div aria-busy="true" className="flex flex-col gap-3">
        <p className="text-small text-muted-foreground">{line}</p>
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    </PageBody>
  );
}

/** A firm screen whose read failed: what couldn't load, and Try again. */
export function FirmLoadError({ line }: { line: string }) {
  return (
    <PageBody>
      <div role="alert" className="flex flex-col items-start gap-4">
        <p className="text-body">{line}</p>
        <RetryButton />
      </div>
    </PageBody>
  );
}

/**
 * A page's Suspense fallback in the frame. The frame reads the pathname, which a dynamic route (`/clients/<id>`)
 * only has at request time, so it sits in its own boundary: the prerendered shell is empty, and a request
 * shows the frame with the loading line.
 */
export function FrameFallback({ children }: { children: ReactNode }) {
  return <Suspense fallback={null}>{children}</Suspense>;
}

/** History's row padding: 16px, 24px from 640px; 12px tall. */
export const ROW = "px-4 py-3 sm:px-6";

/** A row link in a firm list, as History's: a 44px target, a quiet tint on hover. */
export const ROW_LINK = cn("flex min-h-11 min-w-0 flex-col gap-1 transition-colors hover:bg-accent", ROW, FOCUS_RING, "focus-visible:outline-offset-[-2px]");

/** A row's leading mark: a neutral 32px tile with a 16px icon, as each Documents row leads with its file icon. */
export function RowIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span aria-hidden data-row-icon="" className="inline-flex size-8 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground">
      <Icon className="size-4" />
    </span>
  );
}

/** A row link with a leading tile: the tile, then the row's lines. */
export const ROW_LINK_WITH_ICON = cn(ROW_LINK, "flex-row items-center gap-3");

/** A list in History's card: hairlines between rows, none after the last. */
export function RowCard({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <Card className="overflow-hidden">
      <ul aria-label={label} className="flex flex-col">
        {children}
      </ul>
    </Card>
  );
}

/** A row of a `RowCard`. */
export const ROW_ITEM = "border-b border-border last:border-b-0";

/** A section's heading inside a firm screen. */
export function SectionHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="text-title font-medium">
      {children}
    </h2>
  );
}
