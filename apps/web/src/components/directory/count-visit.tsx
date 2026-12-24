"use client";

import { useEffect, useRef } from "react";

/**
 * Tells the server this page was opened, and from what: its owner's Share tab counts it (S25). A card, a signature or
 * a badge adds `?from=` to the address, which is taken off again so a link copied from here doesn't say it too.
 * Nothing is kept in the browser. Shows nothing.
 */
export function CountVisit({ slug }: { slug: string }) {
  const told = useRef<string | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    const from = url.searchParams.get("from");
    if (from !== null) {
      url.searchParams.delete("from");
      window.history.replaceState(window.history.state, "", url);
    }
    // A page opened in a tab nobody has looked at yet hasn't been read.
    const tell = () => {
      if (document.visibilityState !== "visible" || told.current === slug) return;
      told.current = slug;
      navigator.sendBeacon("/api/directory/visits", new Blob([JSON.stringify({ slug, from })], { type: "application/json" }));
    };
    tell();
    document.addEventListener("visibilitychange", tell);
    return () => document.removeEventListener("visibilitychange", tell);
  }, [slug]);
  return null;
}
