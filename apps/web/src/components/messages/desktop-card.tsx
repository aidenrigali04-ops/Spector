"use client";

import { X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { Button, IconButton } from "@/components/ui";
import { askDesktop, useDesktop } from "./desktop";

/** This browser has been asked, by whoever used it: it's once for all of them, so signing out leaves it. */
const ASKED = "spector-desktop-asked";

function asked(): boolean {
  try {
    return localStorage.getItem(ASKED) !== null;
  } catch {
    // Storage is blocked: it can't be remembered, so it isn't asked.
    return true;
  }
}

/** Offers desktop notifications, once in each browser. Preferences has them after that. */
export function DesktopCard({ onDone }: { onDone: () => void }) {
  const state = useDesktop();
  // The server can't know, so it draws nothing.
  const before = useSyncExternalStore(() => () => {}, asked, () => true);
  const [done, setDone] = useState(false);
  if (state !== "default" || before || done) return null;
  const finish = () => {
    try {
      localStorage.setItem(ASKED, "1");
    } catch {
      // It's asked again another day.
    }
    setDone(true);
    onDone();
  };
  return (
    <section aria-label="Desktop notifications" className="m-2 shrink-0 rounded-md border border-line bg-card p-3 max-md:hidden">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-medium text-ink">Get notified on this computer</h3>
        <IconButton label="Not now" size="sm" onClick={finish} className="-mt-1 -mr-1">
          <X />
        </IconButton>
      </div>
      <p className="mt-0.5 text-xs text-muted">When someone messages or mentions you, whichever page of Spector you’re on.</p>
      <Button size="sm" className="mt-2" onClick={() => void askDesktop().then(finish)}>
        Turn on
      </Button>
    </section>
  );
}
