"use client";

import { useSyncExternalStore } from "react";
import { buildDemo, DEMO_VERSION } from "./data";
import { localToday } from "./dates";
import type { Agreement, Demo, Doc, Invoice, Matter } from "./types";

/**
 * The sample firm as this visitor has changed it. It lives in this tab (sessionStorage) and nowhere else: `/try` sends
 * nothing to the server, and closing the tab, or Start over, puts the sample back.
 */
const KEY = "spector:try";

let state: Demo | null = null;
let saving: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function stored(today: string): Demo | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    const d = raw ? (JSON.parse(raw) as Demo) : null;
    return d && d.version === DEMO_VERSION && d.today === today ? d : null;
  } catch {
    return null;
  }
}

function read(): Demo {
  if (!state) {
    const today = localToday();
    state = stored(today) ?? buildDemo(today);
  }
  return state;
}

function save() {
  saving = null;
  try {
    if (state) sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // A full or refused store: the demo still works, it just won't survive a reload.
  }
}

function set(next: Demo) {
  state = next;
  if (saving) clearTimeout(saving);
  saving = setTimeout(save, 250);
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  // A reload inside the quarter second a change waits must not lose it.
  window.addEventListener("pagehide", save);
  return () => {
    listeners.delete(l);
    if (listeners.size === 0) window.removeEventListener("pagehide", save);
  };
}

/** The sample firm, or null until the browser has read it (its dates come from the visitor's clock). */
export const useDemoOrNull = (): Demo | null => useSyncExternalStore(subscribe, read, () => null);

/** What the first page is drawn from before there's a browser: the sample as it stands on one fixed day, which the browser starts from too. */
const DRAWN_ON = "2027-01-04";
let drawn: Demo | null = null;
const asDrawn = (): Demo => (drawn ??= buildDemo(DRAWN_ON));

/** The sample firm. A screen that shows dates waits until the browser has read it (`whenReady` in screen.tsx). */
export const useDemo = (): Demo => useSyncExternalStore(subscribe, read, asDrawn);

export const update = (fn: (d: Demo) => Demo) => set(fn(read()));
let starts = 0;
export function startOver() {
  starts += 1;
  set(buildDemo(localToday()));
}
/** How often the sample was started over in this tab. A screen from before that goes with it, half-typed words and all. */
export const useStarts = (): number => useSyncExternalStore(subscribe, () => starts, () => 0);
export const current = read;

let made = 0;
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(made += 1)}`;

type ListKey = "docs" | "agreements" | "invoices" | "matters";
type Item = { docs: Doc; agreements: Agreement; invoices: Invoice; matters: Matter };

/** Change one record of a list. */
export function patch<K extends ListKey>(list: K, id: string, change: Partial<Item[K]> | ((x: Item[K]) => Partial<Item[K]>)) {
  update((d) => ({
    ...d,
    [list]: (d[list] as Item[K][]).map((x) => (x.id === id ? { ...x, ...(typeof change === "function" ? change(x) : change) } : x)),
  }));
}
export function add<K extends ListKey>(list: K, item: Item[K]) {
  update((d) => ({ ...d, [list]: [item, ...d[list]] }));
}
export function remove(list: ListKey, id: string) {
  update((d) => ({ ...d, [list]: (d[list] as { id: string }[]).filter((x) => x.id !== id) }));
}

// ───────────── What the records add up to ─────────────

export const invoiceTotal = (i: Invoice) => i.lines.reduce((n, l) => n + l.amount, 0);
export const isOverdue = (i: Invoice, today: string) => i.status === "Sent" && i.due !== null && i.due < today;
export const clientName = (d: Demo, id: string | null) => d.clients.find((c) => c.id === id)?.name ?? "";
export const matterName = (d: Demo, id: string | null) => d.matters.find((m) => m.id === id)?.name ?? "";
