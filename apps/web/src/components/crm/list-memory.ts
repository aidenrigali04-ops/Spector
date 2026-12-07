"use client";

import { useSyncExternalStore } from "react";

/*
 * The clients list as it was last seen, filters and all, so "Clients" at the top of a record goes
 * back to that list rather than to a fresh one. Kept for this tab only.
 */

const KEY = "specter:clients:list";
const LIST = /^\/clients(\?[^#]*)?$/;
const FRESH = "/clients";

export function rememberClientList(href: string): void {
  try {
    sessionStorage.setItem(KEY, href);
  } catch {
    // Storage can be off (private windows, policies); the way back is then the fresh list.
  }
}

function read(): string {
  try {
    const href = sessionStorage.getItem(KEY);
    return href && LIST.test(href) ? href : FRESH;
  } catch {
    return FRESH;
  }
}

const subscribe = () => () => {};

/** Where "Clients" leads from a record: the list as it was, or the fresh list on the server and first visits. */
export function useClientListHref(): string {
  return useSyncExternalStore(subscribe, read, () => FRESH);
}
