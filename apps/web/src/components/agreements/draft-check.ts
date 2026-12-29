"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { OFFLINE_COPY } from "../ai/asking";
import { UNSAVED } from "./card-words";

/** One reading of a draft: what it found, or why there's nothing to show. */
export type Check<T> = { status: "asking" } | { status: "failed"; message: string; from: number } | { status: "done"; found: T; run: number };
export interface DraftCheck<T> {
  /** Null until it's first asked for. */
  check: Check<T> | null;
  run: (from?: number) => void;
  /** Stops it, or takes away what it found. */
  clear: () => void;
}

/**
 * A draft read by Spector, and what it found (AI in Agreements, parts 3 and 4), kept while the panel is put away.
 * `route` is what's asked, and its answer has what was found under `as`. `asks` counts the times it was asked for
 * elsewhere on the page.
 */
export function useDraftCheck<T>(route: string, as: string, asks: number, settle: () => Promise<boolean>): DraftCheck<T> {
  const [check, setCheck] = useState<Check<T> | null>(null);
  const running = useRef<AbortController | null>(null);
  const runs = useRef(0);

  const run = useCallback(
    async (from = 0) => {
      if (running.current) return;
      const asked = (running.current = new AbortController());
      setCheck({ status: "asking" });
      const end = (next: Check<T> | null) => {
        if (running.current !== asked) return;
        running.current = null;
        setCheck(next);
      };
      const failed = (message: string) => end({ status: "failed", message, from });
      try {
        // It reads the last save.
        if (!(await settle())) return failed(UNSAVED);
        if (asked.signal.aborted) return;
        const response = await fetch(route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from }), signal: asked.signal });
        const body = (await response.json().catch(() => null)) as ({ error?: string } & Record<string, unknown>) | null;
        if (response.ok && body?.[as]) end({ status: "done", found: body[as] as T, run: ++runs.current });
        else failed(body?.error ?? OFFLINE_COPY);
      } catch {
        failed(OFFLINE_COPY);
      }
    },
    [route, as, settle],
  );
  const clear = useCallback(() => {
    running.current?.abort();
    running.current = null;
    setCheck(null);
  }, []);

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
  useEffect(() => () => running.current?.abort(), []);

  return { check, run: (from) => void run(from), clear };
}
