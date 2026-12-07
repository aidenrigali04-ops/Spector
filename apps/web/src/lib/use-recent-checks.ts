"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { parseCheckRecord, type CheckRecord } from "./check-record";

export const RECENT_LIMIT = 8;

/** Said when the store's list couldn't be read: History with a Try again button, Recent as a quiet note. */
export const LOAD_FAILED_COPY = "Couldn't load your checks.";

/** Fired on `window` when a check was deleted under the page, so the Recent list drops it and refetches. */
export const CHECKS_CHANGED_EVENT = "spector:checks-changed";
export const announceChecksChanged = (deletedId: string) =>
  window.dispatchEvent(new CustomEvent<{ id: string }>(CHECKS_CHANGED_EVENT, { detail: { id: deletedId } }));

export interface RecentChecks {
  checks: CheckRecord[];
  ready: boolean;
  /** The last load failed (an error answer, unreadable JSON, or no connection). */
  failed: boolean;
}

/** `GET /api/checks?limit=N`: the records, or null when the answer isn't a list. Throws on no connection. */
export async function fetchChecks(limit: number, signal?: AbortSignal): Promise<CheckRecord[] | null> {
  const res = await fetch(`/api/checks?limit=${limit}`, { signal, cache: "no-store" });
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as { checks?: unknown } | null;
  if (!body || !Array.isArray(body.checks)) return null;
  return body.checks.map(parseCheckRecord).filter((c): c is CheckRecord => c !== null);
}

/**
 * The latest checks from the store (`GET /api/checks?limit=8`), for the sidebar's Recent list. Fetched
 * again when the page changes and when `refresh` changes (the run on screen starts or settles). `enabled`
 * false (no store) fetches nothing. A failed load keeps the list it had and sets `failed`.
 */
export function useRecentChecks(
  limit: number = RECENT_LIMIT,
  { enabled = true, refresh }: { enabled?: boolean; refresh?: string } = {},
): RecentChecks {
  const pathname = usePathname();
  const [state, setState] = useState<RecentChecks>({ checks: [], ready: false, failed: false });
  const [changed, setChanged] = useState(0);
  useEffect(() => {
    const bump = (e: Event) => {
      // Gone from the list at once, so a refetch that fails can't leave a link to a check that isn't there.
      const id = (e as CustomEvent<{ id?: string }>).detail?.id;
      if (id) setState((prev) => ({ ...prev, checks: prev.checks.filter((c) => c.id !== id) }));
      setChanged((n) => n + 1);
    };
    window.addEventListener(CHECKS_CHANGED_EVENT, bump);
    return () => window.removeEventListener(CHECKS_CHANGED_EVENT, bump);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetchChecks(limit, controller.signal)
      .then((checks) => setState((prev) => (checks ? { checks, ready: true, failed: false } : { ...prev, ready: true, failed: true })))
      .catch(() => {
        if (!controller.signal.aborted) setState((prev) => ({ ...prev, ready: true, failed: true }));
      });
    return () => controller.abort();
  }, [enabled, limit, pathname, refresh, changed]);

  return state;
}
