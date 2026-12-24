import { useSyncExternalStore } from "react";

/*
 * The state a visitor picked on the map. The hero sets it and the last card's search starts from it, so it's kept here
 * rather than in either. It lasts until the page is reloaded and goes nowhere else.
 */
/** The state the page opens on. */
export const FIRST = "CA";
let picked = FIRST;
const listeners = new Set<() => void>();

export function pickState(code: string) {
  picked = code;
  for (const tell of listeners) tell();
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
};

export const usePickedState = () => useSyncExternalStore(subscribe, () => picked, () => FIRST);
