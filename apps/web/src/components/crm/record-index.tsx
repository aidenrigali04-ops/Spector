"use client";

import { clsx } from "clsx";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useOptimistic, useSyncExternalStore, useTransition } from "react";

/*
 * The frame every record index shares (Clients now; People and Matters later), modeled on
 * HubSpot's: the title with its count and actions, the view tabs, the filter bar, then the table
 * filling the rest of the page with its own scroll, so the header row and the name column stay put.
 */
export function RecordIndex({
  logo,
  title,
  count,
  actions,
  children,
}: {
  logo: React.ReactNode;
  title: string;
  /** The number of records, beside the title. Streams in on its own. */
  count?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    // A container, so its toolbar follows the room the index has: the preview can take half the window.
    <div className="@container/index flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-4 md:px-6">
        {logo}
        <h1 className="flex min-w-0 items-baseline gap-2 text-xl font-semibold text-ink">
          {title} {count}
        </h1>
        {actions ? <div className="ml-auto flex items-center gap-2">{actions}</div> : null}
      </header>
      {children}
    </div>
  );
}

/** The record count beside the title. */
export function RecordCount({ value }: { value: number }) {
  return <span className="text-base font-normal text-muted tabular-nums">{value.toLocaleString("en-US")}</span>;
}

/** The filter bar's row: search and quick filters on the left, anything else on the right. */
export function IndexToolbar({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={clsx("flex shrink-0 flex-wrap items-center gap-2 px-4 py-3 md:px-6", className)}>{children}</div>;
}

interface IndexState<Q> {
  /** The query on screen: the URL's, or the one just asked for while it loads. */
  query: Q;
  /** True while a new view, filter, sort or page loads. The old rows stay, dimmed. */
  pending: boolean;
  /** Show `next`. Filters and sorts replace the address; views and pages add to history, so Back returns. */
  navigate: (next: Q, params: URLSearchParams, history?: "replace" | "push") => void;
}

/** The index's state, and the query the server rendered with: what a part shows while it hydrates. */
const IndexStateContext = createContext<(IndexState<unknown> & { served: unknown }) | null>(null);

const noSubscription = () => () => {};

/**
 * False while this component hydrates and true from then on (and from the start for one that mounts
 * in the browser): what it renders before hydrating must be what the server sent.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}

/**
 * Holds an index's query. Changes show at once (optimistically) and the address follows; the
 * server renders the new rows from the address, so a reload or a shared link shows the same list.
 */
export function IndexStateProvider<Q>({ query, children }: { query: Q; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [optimistic, setOptimistic] = useOptimistic(query);

  const navigate = useCallback(
    (next: Q, params: URLSearchParams, history: "replace" | "push" = "replace") => {
      const search = params.toString();
      const href = search ? `${pathname}?${search}` : pathname;
      startTransition(() => {
        setOptimistic(next);
        if (history === "push") router.push(href, { scroll: false });
        else router.replace(href, { scroll: false });
      });
    },
    [pathname, router, setOptimistic],
  );

  const value = useMemo(() => ({ query: optimistic, served: query, pending, navigate }), [optimistic, query, pending, navigate]);
  return <IndexStateContext.Provider value={value as IndexState<unknown> & { served: unknown }}>{children}</IndexStateContext.Provider>;
}

export function useIndexState<Q>(): IndexState<Q> {
  const state = useContext(IndexStateContext);
  const hydrated = useHydrated();
  if (!state) throw new Error("useIndexState must be used inside <IndexStateProvider>");
  // A part of the page that hydrates after a search or filter was already asked for (the rows stream
  // in after the toolbar) renders once as the server did, then shows the change. React keeps the
  // server's attributes where hydration disagrees, so the pager would point at the old list for good.
  if (!hydrated) return { query: state.served as Q, pending: false, navigate: state.navigate };
  return state as IndexState<Q>;
}

/** True when a click should go to the browser (a new tab or window), not to the index. */
export const opensElsewhere = (e: React.MouseEvent) => e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;
