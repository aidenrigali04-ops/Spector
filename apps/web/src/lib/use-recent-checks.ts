"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { parseCheckRecord, type CheckRecord } from "./check-record";

export const RECENT_LIMIT = 8;

/**
 * The latest checks from the store (`GET /api/checks?limit=8`), for the sidebar's Recent list. Fetched
 * again when the page changes and when `refresh` changes (the run on screen starts or settles). `enabled`
 * false (no store) fetches nothing. A failed fetch keeps the list it had.
 */
export function useRecentChecks(
  limit: number = RECENT_LIMIT,
  { enabled = true, refresh }: { enabled?: boolean; refresh?: string } = {},
): { checks: CheckRecord[]; ready: boolean } {
  const pathname = usePathname();
  const [state, setState] = useState<{ checks: CheckRecord[]; ready: boolean }>({ checks: [], ready: false });

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetch(`/api/checks?limit=${limit}`, { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ checks?: unknown }>) : null))
      .then((body) => {
        if (!body || !Array.isArray(body.checks)) {
          setState((prev) => ({ ...prev, ready: true }));
          return;
        }
        const checks = body.checks.map(parseCheckRecord).filter((c): c is CheckRecord => c !== null);
        setState({ checks, ready: true });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState((prev) => ({ ...prev, ready: true }));
      });
    return () => controller.abort();
  }, [enabled, limit, pathname, refresh]);

  return state;
}
