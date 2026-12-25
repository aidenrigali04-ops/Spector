import type { Typed } from "@spector/core/messages";
import { useSyncExternalStore } from "react";

/*
 * What's typed in each conversation, for this page's life; the server keeps it past that (message_drafts). It's held
 * here and not in the composer because Next keeps the last few conversations mounted but hidden: a draft deleted in
 * Drafts & sent has to be gone when one of them comes back.
 */
const NOTHING: Typed = { text: "", mentions: [] };
const held = new Map<string, Typed>();
/** Typed in before it was known what the server kept there. That isn't to be saved over. */
const early = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** Holds what's typed. `known` is false while it isn't known what the server kept there. */
export function holdDraft(channelId: string, typed: Typed, known = true): void {
  if (!known && !held.has(channelId)) early.add(channelId);
  held.set(channelId, typed);
  for (const fn of listeners) fn();
}

/** What's typed in a conversation on this page, if anything was. */
export const heldDraft = (channelId: string): Typed => held.get(channelId) ?? NOTHING;

/** Whether what's typed here waits for what the server kept, so it isn't saved over that. */
export const draftWaits = (channelId: string): boolean => early.has(channelId);

/** What was there first, then what's been typed since. */
export const typedAfter = (first: Typed, since: Typed): Typed => (since.text ? { text: `${first.text}\n${since.text}`, mentions: [...first.mentions, ...since.mentions] } : first);

/** What the server kept is known. When something was typed before it was, that goes after it, and the two are given back to save. */
export function draftArrived(channelId: string, saved: Typed | null): Typed | null {
  if (!early.delete(channelId)) return null;
  if (saved?.text) holdDraft(channelId, typedAfter(saved, heldDraft(channelId)));
  return heldDraft(channelId);
}

/** What's typed in a conversation: on this page, or what the server kept. */
export function useDraft(channelId: string, saved: Typed | null): Typed {
  return useSyncExternalStore(
    subscribe,
    () => held.get(channelId) ?? saved ?? NOTHING,
    () => saved ?? NOTHING,
  );
}
