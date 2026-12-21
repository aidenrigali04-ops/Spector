"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/*
 * M2 Calendar, slice 6: live updates. While the calendar is on screen it asks every 20 seconds, and again when the
 * tab comes back, whether anything changed (`/api/calendar/version`), and reads the view again when it has. It holds
 * off while `busy` says the person is in the middle of something (a drag, a draft, a change being saved), and asks
 * again once they're done. A tab out of sight doesn't ask.
 */

export const LIVE_MS = 20_000;

export function useLiveCalendar(busy: boolean): void {
  const router = useRouter();
  // The router and busy as they are now, kept after each render, so a new router doesn't start the asking over.
  const latest = useRef(router);
  const held = useRef(busy);
  const seen = useRef<string | null>(null);
  /** A version that came while the person was busy, read once they're done. */
  const waiting = useRef<string | null>(null);
  useEffect(() => {
    latest.current = router;
  }, [router]);

  useEffect(() => {
    let gone = false;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const res = await fetch("/api/calendar/version", { cache: "no-store" }).catch(() => null);
      if (gone || !res?.ok) return;
      const body = (await res.json().catch(() => null)) as { version?: unknown } | null;
      if (typeof body?.version !== "string") return;
      if (seen.current !== null && body.version !== seen.current) {
        if (held.current || document.querySelector("[data-calendar-hold]")) {
          // Not now: once they're done, or at the next ask.
          waiting.current = body.version;
          return;
        }
        waiting.current = null;
        latest.current.refresh();
      }
      seen.current = body.version;
    };
    void check();
    const timer = window.setInterval(() => void check(), LIVE_MS);
    const back = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      gone = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, []);

  // Done with what held it: a change that came meanwhile is read now.
  useEffect(() => {
    held.current = busy;
    if (!busy && waiting.current !== null) {
      seen.current = waiting.current;
      waiting.current = null;
      latest.current.refresh();
    }
  }, [busy]);
}
