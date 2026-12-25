"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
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

const NamesContext = createContext<NamesApi>({ names: null, refresh: () => {} });

export const useNames = () => useContext(NamesContext);

export function NamesProvider({ children }: { children: React.ReactNode }) {
  const [names, setNames] = useState<SearchNames | null>(null);
  const read = useRef(-Infinity);
  const refresh = useCallback(() => {
    if (performance.now() - read.current < FRESH_MS) return;
    read.current = performance.now();
    void fetch("/api/messages/names")
      .then((res) => (res.ok ? (res.json() as Promise<SearchNames>) : Promise.reject(new Error(String(res.status)))))
      .then(setNames)
      .catch(() => {
        read.current = -Infinity;
        setNames((n) => n ?? { channels: [], people: [] });
      });
  }, []);
  useEffect(refresh, [refresh]);
  const api = useMemo(() => ({ names, refresh }), [names, refresh]);
  return <NamesContext.Provider value={api}>{children}</NamesContext.Provider>;
}
