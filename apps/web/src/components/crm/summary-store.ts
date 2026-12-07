"use client";

import { useEffect, useSyncExternalStore } from "react";

/*
 * The summaries a preview reads (a client's, a person's), kept for this tab: one seen before shows
 * at once and refreshes each time the preview opens. Signing out reloads the page, which clears them.
 */

export type Loaded<T> = { state: "found"; summary: T } | { state: "missing" } | { state: "signed-out" } | { state: "failed" };

const KEEP = 50;

export interface SummaryStore<T> {
  /** The summary: undefined while the first read is on its way. Each new `nonce` refreshes it. */
  useSummary: (id: string, nonce: number) => Loaded<T> | undefined;
  /** Reads a summary again after something changed on the record. */
  reread: (id: string) => void;
  /** Forgets a failed read and reads again: Try again. */
  retry: (id: string) => void;
}

/** A store for summaries read from `url(id)` as the signed-in person. */
export function summaryStore<T>(url: (id: string) => string): SummaryStore<T> {
  const loaded = new Map<string, Loaded<T>>();
  const reading = new Set<string>();
  /** Asked for again while a read was on its way: that read may predate a change. */
  const again = new Set<string>();
  const listeners = new Set<() => void>();

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const settle = (id: string, next: Loaded<T> | undefined) => {
    if (next) {
      loaded.delete(id);
      loaded.set(id, next);
      if (loaded.size > KEEP) loaded.delete(loaded.keys().next().value!);
    } else {
      loaded.delete(id);
    }
    for (const listener of listeners) listener();
  };

  const fetchSummary = async (id: string): Promise<Loaded<T>> => {
    try {
      const res = await fetch(url(id), { cache: "no-store", headers: { accept: "application/json" } });
      if (res.ok) return { state: "found", summary: (await res.json()) as T };
      if (res.status === 404) return { state: "missing" };
      if (res.status === 401) return { state: "signed-out" };
    } catch {
      // Offline, or the server went away: the same as an error answer.
    }
    return { state: "failed" };
  };

  const read = (id: string) => {
    if (reading.has(id)) return;
    reading.add(id);
    void fetchSummary(id).then((next) => {
      reading.delete(id);
      // A refresh that fails keeps the summary already on screen.
      if (!(next.state === "failed" && loaded.get(id)?.state === "found")) settle(id, next);
      if (again.delete(id)) read(id);
    });
  };

  return {
    useSummary(id, nonce) {
      const current = useSyncExternalStore(
        subscribe,
        () => loaded.get(id),
        () => undefined,
      );
      useEffect(() => {
        read(id);
      }, [id, nonce]);
      return current;
    },
    reread(id) {
      if (reading.has(id)) again.add(id);
      else read(id);
    },
    retry(id) {
      settle(id, undefined);
      read(id);
    },
  };
}
