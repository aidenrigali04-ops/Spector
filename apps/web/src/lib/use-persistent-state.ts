"use client";

import { useCallback, useSyncExternalStore } from "react";

const EVENT = "spector:storage";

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

type Kind = "local" | "session";

const store = (kind: Kind) => (kind === "session" ? window.sessionStorage : window.localStorage);
const slot = (kind: Kind, key: string) => `${kind}:${key}`;

function read(kind: Kind, key: string): string | null {
  if (memory.has(slot(kind, key))) return memory.get(slot(kind, key)) ?? null;
  try {
    return store(kind).getItem(key);
  } catch {
    return null;
  }
}

/**
 * A string remembered in localStorage (drafts, rail state, panel width), safe for server rendering:
 * the server and first client render use `fallback`, then the stored value. `{ session: true }` keeps it
 * in sessionStorage instead: this tab only, gone when the tab closes (the current run).
 */
export function usePersistentState(
  key: string,
  fallback: string,
  { session = false }: { session?: boolean } = {},
): [string, (next: string) => void] {
  const kind: Kind = session ? "session" : "local";
  const value = useSyncExternalStore(
    subscribe,
    () => read(kind, key) ?? fallback,
    () => fallback,
  );
  const set = useCallback(
    (next: string) => {
      memory.set(slot(kind, key), next === fallback ? null : next);
      try {
        if (next === fallback) store(kind).removeItem(key);
        else store(kind).setItem(key, next);
      } catch {
        // Not remembered across reloads, but the in-memory copy keeps the UI working.
      }
      window.dispatchEvent(new Event(EVENT));
    },
    [kind, key, fallback],
  );
  return [value, set];
}

/** Tests only: forget the in-memory copies, so one test's stored values don't leak into the next. */
export function forgetPersistentStateForTests(): void {
  memory.clear();
}
