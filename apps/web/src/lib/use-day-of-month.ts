"use client";

import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};
const today = () => new Date().getDate();
const onServer = () => null;

/**
 * Today's day of the month in the reader's own time zone, for the Calendar logo. Null on the server and while
 * hydrating (the server's clock and zone aren't the reader's); read again on each render after that.
 */
export function useDayOfMonth(): number | null {
  return useSyncExternalStore(noSubscribe, today, onServer);
}
