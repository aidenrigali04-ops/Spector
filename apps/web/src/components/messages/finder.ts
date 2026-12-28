"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

/*
 * What ⌘K finds in Messages while Messages is open. Its sidebar offers it (find-places.tsx); on every other page this
 * is all there is, and it finds nothing.
 */

export interface FoundPlace {
  id: string;
  label: string;
  detail?: string;
  art: React.ReactNode;
  run: () => void;
}

export interface Finder {
  /** What the page has already: what's typed names it, or with nothing typed where you may want to go. */
  here: (typed: string) => FoundPlace[];
  /** What has to be asked for. */
  more: (typed: string) => Promise<FoundPlace[]>;
}

let offered: Finder | null = null;
const listeners = new Set<() => void>();
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

export function offerFinder(finder: Finder | null): void {
  offered = finder;
  listeners.forEach((tell) => tell());
}

/** How long typing pauses before more is asked for. */
const PAUSE_MS = 150;

/** What's found as it's typed, or null outside Messages. */
export function useFoundInMessages(typed: string): FoundPlace[] | null {
  const finder = useSyncExternalStore(subscribe, () => offered, () => null);
  const words = typed.trim();
  const [asked, setAsked] = useState<{ words: string; found: FoundPlace[] } | null>(null);
  useEffect(() => {
    if (!finder || !words) return;
    let wanted = true;
    const timer = setTimeout(() => void finder.more(words).then((found) => wanted && setAsked({ words, found })), PAUSE_MS);
    return () => {
      wanted = false;
      clearTimeout(timer);
    };
  }, [finder, words]);
  return useMemo(() => finder && [...finder.here(words), ...(words && asked?.words === words ? asked.found : [])], [finder, words, asked]);
}
