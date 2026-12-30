"use client";

import { useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ToastCard } from "../ui";

/*
 * "Couldn't save": the notice a document's unsaved text raises when its editor isn't on screen (the
 * person went to another page of the app while a save was failing, or it failed after they left).
 * It stays, wherever they are, until the text saves, and Open goes back to the document, where the
 * text still is. It lives in a root of its own on the page, since the editor that raised it may be
 * hidden for Back or gone, and the page on screen may be any of the app's.
 */

export interface SaveAlert {
  id: string;
  title: string;
  /**
   * Failing and trying again; offline; signed out; refused for a newer revision, or because someone else is
   * editing; the document went to the trash; refused because this tab is on an older version of Spector; or this
   * person can't edit it any more.
   */
  status: "error" | "offline" | "signed_out" | "stale" | "locked" | "removed" | "outdated" | "view_only";
  /** The save was refused as too long: said as that, not as a failure that will pass. */
  tooLarge?: boolean;
}

const LINE: Record<SaveAlert["status"], string> = {
  error: "Your latest changes are kept here until it saves.",
  offline:
    "You're offline. Your latest changes are kept in this browser and save when you're back online.",
  signed_out: "You were signed out. Sign in again, then open it to save your latest changes.",
  stale:
    "It changed in another tab or by someone else. Your changes are kept in this browser: open it to compare and copy them.",
  locked:
    "Someone else is editing it now. Your changes are kept in this browser: open it to compare and copy them.",
  removed: "It was moved to the trash. Open it and restore it to keep your changes.",
  view_only: "You can't edit it any more. Open it to copy your latest changes.",
  outdated:
    "There's a new version of Spector. Open it and reload: your latest changes are offered back to restore.",
};

let alerts: readonly SaveAlert[] = [];
const listeners = new Set<() => void>();
let root: Root | null = null;
/** The app's own navigation, so Open keeps this tab (and the text kept in it) rather than loading a page. */
let navigate: ((href: string) => void) | null = null;

/** Hands the notices the app's router: an editor does, as it opens. */
export function setSaveNavigator(push: (href: string) => void) {
  navigate = push;
}

export function showSaveAlert(alert: SaveAlert) {
  const at = alerts.findIndex((a) => a.id === alert.id);
  const was = alerts[at];
  if (
    was &&
    was.title === alert.title &&
    was.status === alert.status &&
    was.tooLarge === alert.tooLarge
  )
    return;
  alerts = at >= 0 ? alerts.map((a, i) => (i === at ? alert : a)) : [...alerts, alert];
  mount();
  for (const listener of listeners) listener();
}

export function hideSaveAlert(id: string) {
  if (!alerts.some((a) => a.id === id)) return;
  alerts = alerts.filter((a) => a.id !== id);
  for (const listener of listeners) listener();
}

function mount() {
  if (root || typeof document === "undefined") return;
  const host = document.createElement("div");
  host.dataset.spectorSaveAlerts = "";
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(<SaveAlerts />);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function SaveAlerts() {
  const shown = useSyncExternalStore(
    subscribe,
    () => alerts,
    () => alerts,
  );
  if (!shown.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[var(--z-toast)] flex flex-col items-center gap-2 px-4">
      {shown.map((alert) => (
        <ToastCard key={alert.id} tone="danger" role="alert" className="w-full">
          <span className="block font-medium">Couldn&apos;t save &quot;{alert.title}&quot;</span>
          <span className="block text-ink-2">
            {alert.tooLarge
              ? "This document is too long to save. Your latest changes are kept here until it's shorter."
              : LINE[alert.status]}
          </span>
          <a
            href={`/docs/${alert.id}`}
            aria-label={`Open ${alert.title}`}
            onClick={(e) => {
              // A new tab opens the saved document; this tab keeps the unsaved text.
              if (!navigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)
                return;
              e.preventDefault();
              navigate(`/docs/${alert.id}`);
            }}
            className="mt-1 inline-flex h-7 items-center rounded-sm font-medium text-cta-ink underline-offset-[3px] hover:underline"
          >
            Open
          </a>
        </ToastCard>
      ))}
    </div>
  );
}
