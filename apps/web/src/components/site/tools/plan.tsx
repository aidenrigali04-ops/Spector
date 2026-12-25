"use client";

import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { fromQuery, START, toQuery, type HoursPlan } from "./hours";

/*
 * One set of numbers for the whole page, kept in its address so a visitor can bookmark it or send it to someone. The
 * server draws the starting numbers; a link with others takes over once the page is awake.
 */
function numbers() {
  let plan: HoursPlan | null = null;
  let writing: ReturnType<typeof setTimeout> | undefined;
  const watching = new Set<() => void>();
  const get = () => (plan ??= fromQuery(window.location.search));
  return {
    get,
    watch: (f: () => void) => {
      watching.add(f);
      return () => watching.delete(f);
    },
    set: (change: Partial<HoursPlan>) => {
      const next = { ...get(), ...change };
      plan = next;
      for (const f of watching) f();
      // A dragged slider would write dozens of addresses a second, and Safari refuses past a hundred in thirty seconds.
      clearTimeout(writing);
      writing = setTimeout(() => window.history.replaceState(null, "", `${window.location.pathname}${toQuery(next)}${window.location.hash}`), 350);
    },
  };
}

const Numbers = createContext<ReturnType<typeof numbers> | null>(null);
export function HoursPlanProvider({ children }: { children: ReactNode }) {
  const [store] = useState(numbers);
  return <Numbers value={store}>{children}</Numbers>;
}
export function useHoursPlan(): [HoursPlan, (change: Partial<HoursPlan>) => void] {
  const store = useContext(Numbers)!;
  return [useSyncExternalStore(store.watch, store.get, () => START), store.set];
}
