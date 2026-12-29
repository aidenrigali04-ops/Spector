"use client";

import { useSyncExternalStore } from "react";

/*
 * What someone has asked Spector beside their work, and what came of it: in a conversation, over what's new in Messages,
 * on a meeting. It's held here and not on the page, because following an answer to where it's from can open the page
 * afresh, and a page can show the same answer in two places.
 */

export const OFFLINE_COPY = "Spector couldn't be reached. Check your connection and try again.";

export type Reply<Answer> =
  | { status: "asking" }
  | { status: "stopped" }
  | { status: "failed"; message: string; /** Asked again, it would be the same. */ final: boolean }
  | ({ status: "read"; /** One for each answer, so it's shared once. */ sendId: string } & Answer);

const held = new Map<string, { reply: Reply<object> }>();
const running = new Map<string, AbortController>();
/** Where each shows, for those that show in the same place. */
const places = new Map<string, string>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const hold = (key: string, asked: { reply: Reply<object> } | null) => {
  if (asked) held.set(key, asked);
  else held.delete(key);
  for (const fn of listeners) fn();
};

const drop = (key: string) => {
  const was = running.get(key);
  running.delete(key);
  was?.abort();
  hold(key, null);
};

/**
 * What's held for `key`, which says whose it is and where; `takes` reads an answer from what the server sent. Of those
 * with the same `place`, what's asked last is what shows there.
 */
export function useAsking<About extends object, Answer extends object>(key: string, takes: (body: Record<string, unknown>) => Answer | null, place?: string) {
  type Asked = About & { reply: Reply<Answer> };
  const now = () => (held.get(key) as Asked | undefined) ?? null;
  const asked = useSyncExternalStore(subscribe, now, () => null);

  /** Asks. What was asked under the same key gives way. */
  const send = async (about: About, url: string, body: object) => {
    running.get(key)?.abort();
    if (place) {
      for (const [other, its] of places) if (its === place && other !== key) drop(other);
      places.set(key, place);
    }
    const controller = new AbortController();
    running.set(key, controller);
    const settle = (reply: Reply<Answer>) => running.get(key) === controller && hold(key, { ...about, reply });
    hold(key, { ...about, reply: { status: "asking" } });
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: controller.signal });
      const got = (await response.json().catch(() => null)) as (Record<string, unknown> & { error?: string }) | null;
      const answer = response.ok && got ? takes(got) : null;
      settle(answer ? { status: "read", sendId: crypto.randomUUID(), ...answer } : { status: "failed", message: got?.error ?? OFFLINE_COPY, final: [403, 404].includes(response.status) });
    } catch {
      settle(controller.signal.aborted ? { status: "stopped" } : { status: "failed", message: OFFLINE_COPY, final: false });
    }
  };
  const stop = () => running.get(key)?.abort();
  const dismiss = () => drop(key);
  return { asked, now, send, stop, dismiss };
}
