"use client";

import type { RunEvent } from "@spector/core";
import { useEffect, useState } from "react";

export interface RunReplay {
  /** How many events have "arrived" so far. */
  arrived: number;
  /** The position being shown: the newest event while following live, or where the user scrubbed to. */
  position: number;
  total: number;
  following: boolean;
  scrubTo: (position: number) => void;
  jumpToLive: () => void;
}

/**
 * Plays a recorded run at its original pace (sample runs, replays of finished runs) and lets the
 * user scrub back through it. A live run (`live: true`) has every event it holds arrived already: the
 * stream feeds them. The scrub behavior is the same for both. Remount with a new `key` to restart.
 */
export function useRunReplay(
  events: readonly RunEvent[],
  { speed = 1, live = false }: { speed?: number; live?: boolean } = {},
): RunReplay {
  const [played, setArrived] = useState(0);
  const [pinned, setPinned] = useState<number | null>(null);
  const arrived = live ? events.length : played;

  useEffect(() => {
    if (live || events.length === 0) return;
    const start = Date.parse(events[0]!.at);
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timers = events.map((e, i) =>
      window.setTimeout(() => setArrived(i + 1), reduced ? 0 : (Date.parse(e.at) - start) / speed),
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [events, speed, live]);

  const following = pinned === null || pinned >= arrived;
  return {
    arrived,
    position: following ? arrived : pinned,
    total: events.length,
    following,
    scrubTo: (p) => setPinned(Math.max(0, Math.min(p, arrived))),
    jumpToLive: () => setPinned(null),
  };
}
