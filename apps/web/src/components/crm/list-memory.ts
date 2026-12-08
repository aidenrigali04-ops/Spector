"use client";

import { useSyncExternalStore } from "react";

/*
 * Each index as it was last seen, filters and all, so "Clients", "People" or "Matters" at the top of a record
 * goes back to that list rather than to a fresh one. Kept for this tab only.
 */

export type ListName = "clients" | "people" | "matters";

const LISTS: Record<ListName, { key: string; pattern: RegExp; fresh: string }> = {
  clients: { key: "spector:clients:list", pattern: /^\/clients(\?[^#]*)?$/, fresh: "/clients" },
  people: { key: "spector:people:list", pattern: /^\/clients\/people(\?[^#]*)?$/, fresh: "/clients/people" },
  matters: { key: "spector:matters:list", pattern: /^\/matters(\?[^#]*)?$/, fresh: "/matters" },
};

export function rememberList(list: ListName, href: string): void {
  try {
    sessionStorage.setItem(LISTS[list].key, href);
  } catch {
    // Storage can be off (private windows, policies); the way back is then the fresh list.
  }
}

function read(list: ListName): string {
  const { key, pattern, fresh } = LISTS[list];
  try {
    const href = sessionStorage.getItem(key);
    return href && pattern.test(href) ? href : fresh;
  } catch {
    return fresh;
  }
}

const subscribe = () => () => {};

/** Where a list's name leads from a record: the list as it was, or the fresh list on the server and first visits. */
export function useListHref(list: ListName): string {
  return useSyncExternalStore(
    subscribe,
    () => read(list),
    () => LISTS[list].fresh,
  );
}

export const rememberClientList = (href: string) => rememberList("clients", href);
export const useClientListHref = () => useListHref("clients");
