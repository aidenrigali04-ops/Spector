import { LOCK_LEASE_MS, LOCK_POLL_MS } from "@spector/core/docs";

/*
 * The other tabs of this browser that have the same document open to edit. The lease is the person's, not a tab's
 * (use-doc-lock.ts), so a tab that leaves lets it go only when no other tab of theirs is using it: otherwise that
 * tab would lose editing to whoever polls first. Tabs say they're here when they start and at each poll, answer a
 * tab new to them at once, and say they've gone when they leave, over BroadcastChannel `spector:docs:lease`. A tab
 * not heard from for a lease and a poll is taken for gone (it crashed): no lease of its own outlives that. Without
 * BroadcastChannel every tab is alone, and lets the lease go as it leaves.
 */

/** One tab's word to the others. `reply`: answering a tab new to it, which needn't answer back. */
export interface TabNote {
  doc: string;
  tab: string;
  here: boolean;
  reply?: boolean;
}

/** How tabs talk: BroadcastChannel in the browser, a stand-in in tests. Never hears its own notes. */
export interface TabBus {
  post(note: TabNote): void;
  listen(on: (note: TabNote) => void): void;
  close(): void;
}

const CHANNEL = "spector:docs:lease";

/** A tab not heard from for this long is gone. */
export const TAB_GONE_MS = LOCK_LEASE_MS + LOCK_POLL_MS;

/** This browser's tabs, or null where it can't say (no BroadcastChannel). */
export function browserBus(): TabBus | null {
  if (typeof BroadcastChannel !== "function") return null;
  const channel = new BroadcastChannel(CHANNEL);
  return {
    post: (note) => channel.postMessage(note),
    listen: (on) => {
      channel.onmessage = (event: MessageEvent<TabNote>) => on(event.data);
    },
    close: () => channel.close(),
  };
}

export interface LeaseTabs {
  /** This tab has the document open to edit: at the start, at each poll, back from the back-forward cache. */
  here(): void;
  /** Whether another tab of this browser has the document open to edit. */
  othersHere(): boolean;
  /** This tab no longer edits the document (it left, or can't edit it now). */
  gone(): void;
  close(): void;
}

const newTabId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

export function leaseTabs(
  doc: string,
  bus: TabBus | null,
  now: () => number = Date.now,
): LeaseTabs {
  const tab = newTabId();
  const others = new Map<string, number>();
  const post = (here: boolean, reply = false) => {
    try {
      bus?.post({ doc, tab, here, reply });
    } catch {
      // A closed channel: this tab is going anyway.
    }
  };
  bus?.listen((note) => {
    if (!note || note.doc !== doc || note.tab === tab) return;
    if (!note.here) {
      others.delete(note.tab);
      return;
    }
    const known = others.has(note.tab);
    others.set(note.tab, now());
    // A tab new to this one hears back at once, so it knows about this one before it might leave.
    if (!known && !note.reply) post(true, true);
  });
  return {
    here: () => post(true),
    othersHere: () => {
      const at = now();
      for (const [other, seen] of others) if (at - seen > TAB_GONE_MS) others.delete(other);
      return others.size > 0;
    },
    gone: () => post(false),
    close: () => bus?.close(),
  };
}
