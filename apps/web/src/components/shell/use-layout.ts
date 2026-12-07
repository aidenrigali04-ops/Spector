"use client";

import { useSyncExternalStore } from "react";

/** The width at which the frame shows three regions; below it the sidebar and preview become sheets. */
export const WIDE_QUERY = "(min-width: 1024px)";

function subscribeQuery(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const list = window.matchMedia(WIDE_QUERY);
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
}

/**
 * True at 1024px and wider. The server, and the first client render, assume wide; the client corrects
 * it straight after hydration (useSyncExternalStore), so nothing mismatches.
 */
export function useIsWide(): boolean {
  return useSyncExternalStore(
    subscribeQuery,
    () => (typeof window.matchMedia === "function" ? window.matchMedia(WIDE_QUERY).matches : true),
    () => true,
  );
}

function subscribeResize(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

/** The window's width in px; 1440 on the server. */
export function useViewportWidth(): number {
  return useSyncExternalStore(
    subscribeResize,
    () => window.innerWidth,
    () => 1440,
  );
}

const noop = () => () => {};

/** False on the server and during hydration; true from the first client render after it. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}
