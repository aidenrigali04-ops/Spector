"use client";

import { useSyncExternalStore } from "react";

/*
 * Desktop notifications: whether this browser shows them, asking it to, and showing one. Phones show them only from an
 * app that's installed, so there Spector doesn't ask.
 */

/** "none" is a browser that can't. */
export type Desktop = NotificationPermission | "none";

const PHONE = /Android|iPhone|iPad|iPod/;

export const desktopState = (): Desktop => (typeof Notification === "undefined" || PHONE.test(navigator.userAgent) ? "none" : Notification.permission);

const waiting = new Set<() => void>();
const changed = () => waiting.forEach((tell) => tell());
/** What the browser says of it when it's changed in its settings. */
let status: PermissionStatus | null = null;

function subscribe(tell: () => void) {
  waiting.add(tell);
  if (!status)
    void navigator.permissions?.query({ name: "notifications" }).then(
      (s) => {
        status ??= s;
        status.onchange = changed;
      },
      () => undefined,
    );
  return () => void waiting.delete(tell);
}

export const useDesktop = (): Desktop => useSyncExternalStore(subscribe, desktopState, () => "none");

/** Has the browser ask whether Spector may notify. Only from a click: it refuses otherwise. */
export async function askDesktop(): Promise<void> {
  if (desktopState() !== "default") return;
  await Notification.requestPermission().catch(() => undefined);
  changed();
}

export interface Shown {
  title: string;
  body?: string;
  /** One with the same tag takes the place of the last. */
  tag: string;
  /** What a click on it does, once Spector is in front. */
  onOpen: () => void;
}

/** Shows a notification outside the page, for someone who allowed it. */
export function showDesktop({ title, body, tag, onOpen }: Shown) {
  if (desktopState() !== "granted") return;
  try {
    const n = new Notification(title, { body, tag });
    n.onclick = () => {
      window.focus();
      onOpen();
      n.close();
    };
  } catch {
    // Some browsers only notify from a service worker.
  }
}
