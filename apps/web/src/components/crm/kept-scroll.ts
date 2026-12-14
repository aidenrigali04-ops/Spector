"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import { useRouter } from "next/navigation";

/**
 * Keeps a scroller's place while Next hides its page (React's <Activity>, which keeps the last pages so Back can show
 * them again), and goes back to it when Back shows the same visit. A hidden box loses its scroll, and this list
 * scrolls in its own box, not the window, so Next's own scroll restoration doesn't reach it. A fresh visit (a new
 * bfcacheId: the rail, a link) starts where the box is, at the top.
 */
export function useKeptScroll(ref: RefObject<HTMLElement | null>) {
  const { bfcacheId } = useRouter();
  const kept = useRef<{ visit: string; top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    const at = kept.current;
    if (box && at && at.visit === bfcacheId) {
      box.scrollTop = at.top;
      box.scrollLeft = at.left;
    }
    // Runs as the page is hidden, before the box loses its place.
    return () => {
      if (box) kept.current = { visit: bfcacheId, top: box.scrollTop, left: box.scrollLeft };
    };
  }, [ref, bfcacheId]);
}
