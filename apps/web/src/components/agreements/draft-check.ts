"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { OFFLINE_COPY } from "../ai/asking";
import { UNSAVED } from "./card-words";

export interface DraftCheck<T> {
  /** What it found, and after it what the rest of a long draft had, as each part was read. It stays until the draft has been read again. */
  readings: readonly { found: T; run: number }[];
  /** It's reading now, or couldn't. `rest`: from where the last reading ended. Null when there's nothing to say. */
  now: ({ status: "asking" } | { status: "failed"; message: string }) & { rest: boolean } | null;
  run: (from?: number) => void;
  /** Stops the reading on its way. What was found before stays. */
  stop: () => void;
  /** Stops it, and takes away what it found. */
  clear: () => void;
}

/**
 * A draft read by Spector, and what it found (AI in Agreements), kept while the panel is put away. `route` is what's
 * asked, and its answer has what was found under `holds`. `asks` counts the times it was asked for elsewhere on the page.
 */
export function useDraftCheck<T extends object>(route: string, holds: keyof T & string, asks: number, settle: () => Promise<boolean>): DraftCheck<T> {
  const [readings, setReadings] = useState<DraftCheck<T>["readings"]>([]);
  const [now, setNow] = useState<DraftCheck<T>["now"]>(null);
  const running = useRef<AbortController | null>(null);
  const runs = useRef(0);

  const run = useCallback(
    async (from = 0) => {
      if (running.current) return;
      const asked = (running.current = new AbortController());
      const rest = from > 0;
      setNow({ status: "asking", rest });
      /** False once it was stopped: what comes of it then isn't shown. */
      const over = () => {
        if (running.current !== asked) return false;
        running.current = null;
        return true;
      };
      const failed = (message: string) => over() && setNow({ status: "failed", message, rest });
      try {
        // It reads the last save.
        if (!(await settle())) return failed(UNSAVED);
        if (asked.signal.aborted) return;
        const response = await fetch(route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from }), signal: asked.signal });
        const body = (await response.json().catch(() => null)) as (Partial<T> & { error?: string }) | null;
        if (!response.ok || !body?.[holds]) return failed(body?.error ?? OFFLINE_COPY);
        if (!over()) return;
        const reading = { found: body as T, run: ++runs.current };
        setNow(null);
        setReadings((was) => (rest ? [...was, reading] : [reading]));
      } catch {
        failed(OFFLINE_COPY);
      }
    },
    [route, holds, settle],
  );
  const stop = useCallback(() => {
    running.current?.abort();
    running.current = null;
    setNow(null);
  }, []);
  const clear = useCallback(() => {
    stop();
    setReadings([]);
  }, [stop]);

  const taken = useRef(0);
  useEffect(() => {
    if (taken.current === asks) return;
    // Not in the effect itself: the page has drawn what was pressed first.
    const timer = setTimeout(() => {
      taken.current = asks;
      void run();
    });
    return () => clearTimeout(timer);
  }, [asks, run]);
  // The page may be shown again as it was left: one that was on its way has stopped, and can be asked for again.
  useEffect(() => stop, [stop]);

  return { readings, now, run: (from) => void run(from), stop, clear };
}
