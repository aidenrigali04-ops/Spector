"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { SearchNames } from "@/server/messages/search";

/*
 * Who is at the firm, and every channel the viewer may open, by name: what the search box and a # offer, and what a
 * #name in a message links to. A firm has a channel for each client and matter, so they're read once for all of
 * Messages, beside what's on screen, and not with every conversation.
 */

interface NamesApi {
  /** Null until they're here. */
  names: SearchNames | null;
  /** Reads them again, for whoever and whatever is new since. Those it had stay until then. */
  refresh: () => void;
}

/** Read less than this ago, they're as good as new. */
const FRESH_MS = 10_000;

/** The names, and who is to hear of new ones. */
function namesStore() {
  let names: SearchNames | null = null;
  let read = -Infinity;
  const listeners = new Set<() => void>();
  const set = (next: SearchNames) => {
    names = next;
    for (const fn of listeners) fn();
  };
  return {
    now: () => names,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    refresh: () => {
      if (performance.now() - read < FRESH_MS) return;
      read = performance.now();
      void fetch("/api/messages/names")
        .then((res) => (res.ok ? (res.json() as Promise<SearchNames>) : Promise.reject(new Error(String(res.status)))))
        .then(set)
        .catch(() => {
          read = -Infinity;
          set(names ?? { channels: [], people: [] });
        });
    },
  };
}

const NamesContext = createContext<ReturnType<typeof namesStore>>({ now: () => null, subscribe: () => () => {}, refresh: () => {} });

export function useNames(): NamesApi {
  const { now, subscribe, refresh } = useContext(NamesContext);
  return { names: useSyncExternalStore(subscribe, now, () => null), refresh };
}

/**
 * The context's value never changes. The names can come before the page below has been taken over from the server, and a
 * context that changed then would have React throw the server's messages away and draw them all again.
 */
export function NamesProvider({ children }: { children: React.ReactNode }) {
  const [store] = useState(namesStore);
  useEffect(() => store.refresh(), [store]);
  return <NamesContext.Provider value={store}>{children}</NamesContext.Provider>;
}
