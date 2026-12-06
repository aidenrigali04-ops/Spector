import { Suspense, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/cn";
import { FOCUS_RING } from "@/components/ui/scope";
import { RetryButton } from "./retry-button";

/** The column a firm screen sits in, as History's. */
export function FirmBody({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 md:px-6">
      <div className="flex w-full max-w-[760px] min-w-0 flex-col gap-6 py-8">{children}</div>
    </div>
  );
}

/** A firm screen while it loads: what is loading, and three rows' worth of skeleton. */
export function FirmLoading({ line }: { line: string }) {
  return (
    <FirmBody>
      <div aria-busy="true" className="flex flex-col gap-3">
        <p className="text-small text-muted-foreground">{line}</p>
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    </FirmBody>
  );
}

/** A firm screen whose read failed: what couldn't load, and Try again. */
export function FirmLoadError({ line }: { line: string }) {
  return (
    <FirmBody>
      <div role="alert" className="flex flex-col items-start gap-4 py-8">
        <p className="text-body">{line}</p>
        <RetryButton />
      </div>
    </FirmBody>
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

/** A row link in a firm list: a 44px target, a quiet tint on hover. */
export const ROW_LINK = cn(
  "flex min-h-11 min-w-0 flex-col gap-1 rounded-control px-3 py-3 transition-colors hover:bg-accent",
  FOCUS_RING,
  "focus-visible:outline-offset-[-2px]",
);

/** A section's heading inside a firm screen. */
export function SectionHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="text-title font-medium">
      {children}
    </h2>
  );
}
