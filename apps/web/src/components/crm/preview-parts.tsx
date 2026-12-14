"use client";

import Link from "next/link";
import { useId } from "react";
import { useShell } from "../shell/shell-context";
import { Button, buttonClass, Skeleton } from "../ui";
import type { Loaded } from "./summary-store";

/*
 * What every record preview beside an index shares: the states a summary can be in, the titled
 * blocks it's made of, and its shape while it loads.
 */

/**
 * Open record: the whole record, in place of its preview. The preview of it closes as the record
 * opens, so the record has the page; a ⌘- or Ctrl-click opens it in a new tab and leaves this one
 * as it is.
 */
export function OpenRecordLink({ href }: { href: string }) {
  const { dismissRecord } = useShell();
  return (
    <Link
      href={href}
      className={buttonClass("primary", "sm")}
      onClick={(e) => {
        if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) dismissRecord();
      }}
    >
      Open record
    </Link>
  );
}

/** The summary once it's read, or what to say instead: loading, removed, signed out, or failed with Try again. */
export function PreviewLoad<T>({
  current,
  what,
  onRetry,
  children,
}: {
  current: Loaded<T> | undefined;
  /** What the preview shows, for its messages: "Couldn't load this client." */
  what: string;
  onRetry: () => void;
  children: (summary: T) => React.ReactNode;
}) {
  if (!current) return <PreviewSkeleton />;
  switch (current.state) {
    case "found":
      return children(current.summary);
    case "missing":
      // The same words for a deleted record, a walled one and one that never was, so none is confirmed.
      return <Notice>This {what} was deleted or isn&apos;t available to you.</Notice>;
    case "signed-out":
      return (
        // Reloading the page takes the sign-in route, and brings you back here after.
        <Notice action={<Button onClick={() => window.location.reload()}>Sign in again</Button>}>
          Your session ended. Sign in again to see this {what}.
        </Notice>
      );
    case "failed":
      return (
        <Notice action={<Button onClick={onRetry}>Try again</Button>}>
          Couldn&apos;t load this {what}.
        </Notice>
      );
  }
}

function Notice({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 p-6">
      <p className="text-sm text-muted">{children}</p>
      {action}
    </div>
  );
}

/** "See all 12 matters", when the preview lists only some of them. */
export function more(total: number, shown: number, what: string, record: string) {
  if (total <= shown) return null;
  return (
    <Link href={record} className={buttonClass("link", "sm")}>
      See all {total} {what}
    </Link>
  );
}

export function Block({
  title,
  count,
  more,
  children,
}: {
  title: string;
  count?: number;
  more?: React.ReactNode;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="border-t border-line pt-4">
      <h3 id={id} className="mb-2 text-sm font-semibold text-ink">
        {title}
        {count !== undefined ? (
          <span className="text-xs font-normal text-muted tabular-nums"> {count}</span>
        ) : null}
      </h3>
      {children}
      {more ? <div className="mt-1.5">{more}</div> : null}
    </section>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted">{children}</p>;
}

/** The preview's shape while the summary is on its way. */
export function PreviewSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-5 p-4 md:p-5">
      <span role="status" className="sr-only">
        Loading
      </span>
      <div>
        <div className="flex items-start gap-3">
          <Skeleton className="size-10 rounded-md" />
          <div className="flex-1 pt-0.5">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="mt-2 h-3.5 w-28" />
          </div>
        </div>
        <Skeleton className="mt-4 h-3.5 w-44" />
        <div className="mt-4 flex gap-2">
          <Skeleton className="h-7 w-24 rounded-md" />
          <Skeleton className="h-7 w-24 rounded-md" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i}>
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-1.5 h-4 w-32" />
          </div>
        ))}
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="border-t border-line pt-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="mt-3 h-20 rounded-md" />
        </div>
      ))}
    </div>
  );
}
