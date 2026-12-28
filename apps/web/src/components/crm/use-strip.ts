"use client";

import { useEffect, useLayoutEffect, type RefObject } from "react";

/* One line that scrolls sideways when it doesn't fit: the Clients switcher, the saved views and, on a phone, the filters. */

/**
 * Marks a sideways scroller's edges with more past them (`data-more-start`, `data-more-end`), so `edge-fade` fades
 * just those. Rechecked as it scrolls and as it or its contents change size.
 */
export function useOverflowEdges(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const mark = () => {
      const more = box.scrollWidth - box.clientWidth;
      box.toggleAttribute("data-more-start", more > 1 && box.scrollLeft > 1);
      box.toggleAttribute("data-more-end", more > 1 && box.scrollLeft < more - 1);
    };
    mark();
    box.addEventListener("scroll", mark, { passive: true });
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(mark);
    resized?.observe(box);
    for (const child of box.children) resized?.observe(child);
    return () => {
      box.removeEventListener("scroll", mark);
      resized?.disconnect();
    };
  });
}

/** Keeps the page you're on in the strip's sight, as it opens and as its room changes. The strip alone moves, never the page around it. */
export function useCurrentInView(ref: RefObject<HTMLElement | null>, current: string) {
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const show = () => {
      const here = box.querySelector('[aria-current="page"]');
      const tab = here?.closest("li") ?? here;
      if (!tab) return;
      const r = tab.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      if (r.left < b.left) box.scrollLeft += r.left - b.left - 24;
      else if (r.right > b.right) box.scrollLeft += r.right - b.right + 24;
    };
    show();
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(show);
    resized?.observe(box);
    return () => resized?.disconnect();
  }, [ref, current]);
}
