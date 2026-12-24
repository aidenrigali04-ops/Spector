"use client";

import { useEffect, type ReactNode } from "react";
import { useHydrated } from "@/components/shell/use-layout";

/*
 * The server draws the first page, so on a slow connection it can be read, and pressed, a second or two before its
 * scripts are here. A button pressed in that time is kept, and pressed again once the page is awake. Links work by
 * themselves, and React keeps a form's own button (the question's Send).
 */

declare global {
  interface Window {
    /** Set by the lines below while the first page is asleep. */
    spectorAsleep?: { stop: AbortController; pressed: HTMLElement | null };
  }
}

/** Comes with the page and runs as it arrives, before any script of ours. React never hears of a press kept here, so it isn't answered twice. */
const KEEP_PRESS = `(function(){var a=window.spectorAsleep={stop:new AbortController(),pressed:null};addEventListener("click",function(e){var b=e.target.closest("[data-asleep] button[type=button]");if(b){e.stopImmediatePropagation();a.pressed=b}},{capture:true,signal:a.stop.signal})})()`;

export function KeepsPress({ children }: { children: ReactNode }) {
  // False on the server and while React takes the page over; a page opened from another one is awake from the start.
  const awake = useHydrated();
  useEffect(() => {
    const asleep = window.spectorAsleep;
    if (!asleep) return;
    delete window.spectorAsleep;
    asleep.stop.abort();
    if (asleep.pressed?.isConnected) asleep.pressed.click();
  }, []);
  return (
    <div data-asleep={awake ? undefined : ""} className="contents">
      {awake ? null : <script dangerouslySetInnerHTML={{ __html: KEEP_PRESS }} />}
      {children}
    </div>
  );
}
