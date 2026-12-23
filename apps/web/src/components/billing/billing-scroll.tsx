import type { ReactNode } from "react";

/**
 * The scroll box for a billing screen that brings its own frame (the index, Time, Expenses, Rates). The app frame
 * doesn't scroll, so without it anything below the fold is cut off.
 */
export function BillingScroll({ children }: { children: ReactNode }) {
  return (
    <div data-page-body="" className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-y-auto">
      {children}
    </div>
  );
}
