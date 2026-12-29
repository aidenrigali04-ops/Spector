"use client";

import { useEffect, useState } from "react";

/**
 * The time now: the server's at first (so the page hydrates as it rendered), then the browser's, at once and on each
 * minute. A view opened long after the page was read starts from the browser's clock, not the page's.
 */
export function useNow(initial: string | null): string | null {
  const [now, setNow] = useState(initial);
  useEffect(() => {
    let every = 0;
    const tick = () => setNow(new Date().toISOString());
    tick();
    const first = window.setTimeout(() => {
      tick();
      every = window.setInterval(tick, 60_000);
    }, 60_000 - (Date.now() % 60_000));
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, []);
  return now;
}
