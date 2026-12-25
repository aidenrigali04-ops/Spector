"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useViewerOrNull } from "@/components/viewer";

/** Tells whoever is signed in of new messages, on any page of Spector. Part of the app's frame, so the rest loads after it. */
export function Notifier() {
  const me = useViewerOrNull()?.id;
  const router = useRouter();
  useEffect(() => {
    if (!me) return;
    let here = true;
    let stop: (() => void) | undefined;
    void import("./notices")
      .then(({ watchNotices }) => {
        // A page that can't be fetched would take this one away.
        if (here) stop = watchNotices(me, (href) => navigator.onLine && router.push(href));
      })
      .catch(() => undefined);
    return () => {
      here = false;
      stop?.();
    };
  }, [me, router]);
  return null;
}
