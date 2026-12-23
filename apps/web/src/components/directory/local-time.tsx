"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/** A moment in the reader's own time zone, which only the browser knows; the server draws it in UTC and says so. */
export function LocalTime({ iso }: { iso: string }) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  const text = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: inBrowser ? undefined : "UTC",
    timeZoneName: "short",
  }).format(new Date(iso));
  return <time dateTime={iso}>{text}</time>;
}
