"use client";

import { useSyncExternalStore } from "react";

/**
 * A phone's window: narrower than Tailwind's `sm` (40rem, 640px at the default font size), where the editor's
 * `max-sm:` and `sm:` classes switch to the phone layout; the same query as theirs, so the two agree at any font size. What CSS can't do (pasting only the text) asks this.
 */
export const PHONE_QUERY = "(width < 40rem)";

function subscribe(change: () => void): () => void {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

/** Whether the window is a phone's; false on the server, as the first paint is the wide layout's CSS anyway. */
export function usePhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}
