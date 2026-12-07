"use client";

import { useCallback, useSyncExternalStore } from "react";

const EVENT = "specter:storage";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

/** In-memory copy, so the UI still works when storage is blocked (private mode, full quota). */
const memory = new Map<string, string | null>();

function read(key: string): string | null {
  if (memory.has(key)) return memory.get(key) ?? null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * A string remembered in localStorage (drafts, rail state, panel width), safe for server rendering:
 * the server and first client render use `fallback`, then the stored value.
 */
export function usePersistentState(key: string, fallback: string): [string, (next: string) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => read(key) ?? fallback,
    () => fallback,
  );
  const set = useCallback(
    (next: string) => {
      memory.set(key, next === fallback ? null : next);
      try {
        if (next === fallback) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, next);
      } catch {
        // Not remembered across reloads, but the in-memory copy keeps the UI working.
      }
      window.dispatchEvent(new Event(EVENT));
    },
    [key, fallback],
  );
  return [value, set];
}
