import { useEffect, useRef, useState } from "react";

/** The numbers on their way to where they're going, so a side slides when its length changes. */
export function useGlide(to: readonly number[], ms = 520): readonly number[] {
  const [now, setNow] = useState(to);
  const from = useRef(to);
  useEffect(() => {
    if (from.current === to) return;
    // Another walk has another number of corners, so there is nothing to slide from.
    const start = from.current.length === to.length ? from.current : to;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const began = performance.now();
    const tick = (t: number) => {
      const k = still ? 1 : Math.min(1, (t - began) / ms);
      const eased = 1 - (1 - k) ** 3;
      const next = k === 1 ? to : start.map((s, i) => s + (to[i]! - s) * eased);
      from.current = next;
      setNow(next);
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, ms]);
  return now;
}
