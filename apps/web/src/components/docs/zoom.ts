"use client";

import { parseZoom, type Zoom } from "@spector/core/docs";
import { useCallback, useSyncExternalStore } from "react";

/*
 * The page's zoom, remembered for the person in this browser (Google Docs keeps it per person, not
 * per document). It's kept in localStorage under the person's id, so two people sharing a computer
 * each have their own, and another tab follows a change made here.
 */

const EVENT = "spector:docs-zoom";
const keyFor = (personId: string) => `spector:docs:zoom:${personId}`;

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

/** This tab's own copy, for a browser with storage turned off (private browsing). */
const memory = new Map<string, string>();

function read(personId: string): string | null {
  try {
    return window.localStorage.getItem(keyFor(personId)) ?? memory.get(personId) ?? null;
  } catch {
    return memory.get(personId) ?? null;
  }
}

/** The person's zoom and a way to change it. The server draws 100%; the remembered zoom follows once the page is live. */
export function useZoom(personId: string): [Zoom, (zoom: Zoom) => void] {
  const stored = useSyncExternalStore(
    subscribe,
    () => read(personId),
    () => null,
  );
  const set = useCallback(
    (zoom: Zoom) => {
      memory.set(personId, String(zoom));
      try {
        window.localStorage.setItem(keyFor(personId), String(zoom));
      } catch {
        // Storage turned off: the zoom holds in this tab only.
      }
      window.dispatchEvent(new Event(EVENT));
    },
    [personId],
  );
  return [parseZoom(stored), set];
}
