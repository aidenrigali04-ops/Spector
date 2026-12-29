"use client";

import { useCallback, useSyncExternalStore } from "react";
import { findHash, wordsIn } from "@/lib/find-words";

/** Tells when the address's end changes: Back and Forward, and the router's own moves where the browser says so. */
const subscribe = (heard: () => void) => {
  const moves = (window as { navigation?: EventTarget }).navigation;
  window.addEventListener("hashchange", heard);
  window.addEventListener("popstate", heard);
  moves?.addEventListener("currententrychange", heard);
  return () => {
    window.removeEventListener("hashchange", heard);
    window.removeEventListener("popstate", heard);
    moves?.removeEventListener("currententrychange", heard);
  };
};

/**
 * What is being looked for, kept at the end of the address: Back brings the same search back, and nothing is sent.
 * `tab` is the tab the words belong to, so that a reload opens it again.
 */
export function useFindWords(tab?: string): [string, (words: string) => void] {
  const words = useSyncExternalStore(subscribe, () => wordsIn(window.location.hash), () => "");
  const setWords = useCallback(
    (next: string) => {
      const url = new URL(window.location.href);
      if (tab && findHash(next)) url.searchParams.set("tab", tab);
      window.history.replaceState(null, "", url.pathname + url.search + findHash(next));
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    },
    [tab],
  );
  return [words, setWords];
}
