"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

/** The top bar's breadcrumb list. A chat fills it with its client and title; other pages may add their own. */
export const TOP_BAR_CRUMBS = "top-bar-crumbs";

const subscribe = () => () => {};

/**
 * A page's own trail in the top bar ("Clients / Acme Corp"), as list items. The top bar is part of
 * the shell and renders first, so the list is there to render into; on the server, nothing renders.
 */
export function TopBarCrumbs({ children }: { children: React.ReactNode }) {
  const target = useSyncExternalStore(
    subscribe,
    () => document.getElementById(TOP_BAR_CRUMBS),
    () => null,
  );
  return target ? createPortal(children, target) : null;
}
