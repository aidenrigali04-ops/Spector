"use client";

import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import type { First } from "./first-pages";
import { search, type Entry } from "./search";

/*
 * What the library's search box and its book share: what's typed, what that finds, and the first pages drawn so far.
 * A shelf's first pages are fetched once, when someone first points at it.
 */
interface State {
  entries: Entry[];
  typed: string;
  type: (typed: string) => void;
  found: Entry[];
  pages: Record<string, First>;
  /** Fetches the first pages of these shelves, unless they're here or on their way. */
  bring: (shelves: string[]) => void;
}
const Context = createContext<State | null>(null);

export function useLibrary(): State {
  const state = use(Context);
  if (!state) throw new Error("useLibrary outside LibraryState");
  return state;
}

export function LibraryState({ entries, pages: ready, children }: { entries: Entry[]; /** The ones drawn from the start. */ pages: Record<string, First>; children: ReactNode }) {
  const [typed, type] = useState("");
  const [pages, setPages] = useState(ready);
  const asked = useRef(new Set<string>());
  const bring = useCallback((shelves: string[]) => {
    for (const shelf of shelves) {
      if (asked.current.has(shelf)) continue;
      asked.current.add(shelf);
      fetch(`/legal-templates/pages/${shelf}`)
        .then((r) => (r.ok ? (r.json() as Promise<Record<string, First>>) : Promise.reject(new Error(String(r.status)))))
        .then((got) => setPages((p) => ({ ...p, ...got })))
        // Only the drawing is missing: every name still works. Try again the next time someone points at it.
        .catch(() => asked.current.delete(shelf));
    }
  }, []);
  const found = useMemo(() => search(entries, typed), [entries, typed]);
  const state = useMemo(() => ({ entries, typed, type, found, pages, bring }), [entries, typed, found, pages, bring]);
  return <Context value={state}>{children}</Context>;
}
