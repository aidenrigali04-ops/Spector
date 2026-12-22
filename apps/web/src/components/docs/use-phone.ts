"use client";

import { useSyncExternalStore } from "react";

/**
 * A phone's window: narrower than Tailwind's `sm` (640px), where the editor's `max-sm:` and `sm:`
 * classes switch to the phone layout. What CSS can't do (pasting only the text) asks this.
 */
export const PHONE_QUERY = "(max-width: 639.98px)";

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
