"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

/** The top bar's breadcrumb list. A chat fills it with its client and title; other pages may add their own. */
export const TOP_BAR_CRUMBS = "top-bar-crumbs";
/** The top bar's right-hand tools. A page may add its own there, the check's preview toggle say. */
export const TOP_BAR_ACTIONS = "top-bar-actions";

const subscribe = () => () => {};

/**
 * A page's own trail in the top bar ("Clients / Acme Corp"), as list items. The top bar is part of
 * the shell and renders first, so the list is there to render into; on the server, nothing renders.
 */
export function TopBarCrumbs({ children }: { children: React.ReactNode }) {
  return <TopBarPortal id={TOP_BAR_CRUMBS}>{children}</TopBarPortal>;
}

/** A page's own tools at the right of the top bar. Outside the shell (a test, say), nothing renders. */
export function TopBarActions({ children }: { children: React.ReactNode }) {
  return <TopBarPortal id={TOP_BAR_ACTIONS}>{children}</TopBarPortal>;
}

function TopBarPortal({ id, children }: { id: string; children: React.ReactNode }) {
  const target = useSyncExternalStore(
    subscribe,
    () => document.getElementById(id),
    () => null,
  );
  return target ? createPortal(children, target) : null;
}
