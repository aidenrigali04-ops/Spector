"use client";

import { useCallback, useSyncExternalStore } from "react";

/*
 * A setting Docs remembers for the person in this browser, as Google Docs keeps the zoom, the
 * outline and the word count: per person, not per document. It's kept in localStorage under
 * `spector:docs:<name>:<personId>`, so two people sharing a computer each have their own, with this
 * tab's own copy when storage is turned off (private browsing); another tab follows a change made here.
 */

const EVENT = "spector:docs-setting";
const keyFor = (name: string, personId: string) => `spector:docs:${name}:${personId}`;

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

/** This tab's own copy, for a browser with storage turned off. */
const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

/** The stored value (null until set, and on the server) and a way to change it. */
export function usePersonSetting(
  name: string,
  personId: string,
): [string | null, (value: string) => void] {
  const key = keyFor(name, personId);
  const stored = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null,
  );
  const set = useCallback(
    (value: string) => {
      memory.set(key, value);
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // Storage turned off: the setting holds in this tab only.
      }
      window.dispatchEvent(new Event(EVENT));
    },
    [key],
  );
  return [stored, set];
}
