"use client";

import { useSyncExternalStore } from "react";

/*
 * How much waits for the signed-in person in Messages: unread direct messages, and mentions. The app's frame shows it on
 * every page, so this is all of Messages that's loaded there.
 */

let count = 0;
const listeners = new Set<() => void>();

export function setWaiting(n: number): void {
  if (n === count) return;
  count = n;
  listeners.forEach((tell) => tell());
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

export const useWaiting = (): number => useSyncExternalStore(subscribe, () => count, () => 0);

export const waitingText = (n: number): string => (n > 99 ? "99+" : String(n));
