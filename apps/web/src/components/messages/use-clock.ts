"use client";

import { useMemo, useSyncExternalStore } from "react";

const MINUTE = 60_000;

const everyFewSeconds = (tick: () => void) => {
  const t = setInterval(tick, 10_000);
  return () => clearInterval(t);
};

/**
 * The time to the minute, for "5 minutes ago" and "Today" on a page that stays open. It starts from the server's, and
 * is never behind it: a reminder the page was read with as due is due here too.
 */
export function useClock(loadedAt: string): Date {
  const minute = useSyncExternalStore(
    everyFewSeconds,
    () => Math.floor(Date.now() / MINUTE),
    () => Math.floor(Date.parse(loadedAt) / MINUTE),
  );
  return useMemo(() => new Date(Math.max(minute * MINUTE, Date.parse(loadedAt))), [minute, loadedAt]);
}
