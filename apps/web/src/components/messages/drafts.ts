import type { Typed } from "@spector/core/messages";
import { useSyncExternalStore } from "react";

/*
 * What's typed in each conversation, for this page's life; the server keeps it past that (message_drafts). It's held
 * here and not in the composer because Next keeps the last few conversations mounted but hidden: a draft deleted in
 * Drafts & sent has to be gone when one of them comes back.
 */
const NOTHING: Typed = { text: "", mentions: [] };
const held = new Map<string, Typed>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function holdDraft(channelId: string, typed: Typed): void {
  held.set(channelId, typed);
  for (const fn of listeners) fn();
}

/** What's typed in a conversation on this page, if anything was. */
export const heldDraft = (channelId: string): Typed => held.get(channelId) ?? NOTHING;

/** What's typed in a conversation: on this page, or what the server kept. */
export function useDraft(channelId: string, saved: Typed | null): Typed {
  return useSyncExternalStore(
    subscribe,
    () => held.get(channelId) ?? saved ?? NOTHING,
    () => saved ?? NOTHING,
  );
}
