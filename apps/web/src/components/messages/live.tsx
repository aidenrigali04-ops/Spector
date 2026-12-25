"use client";

import type { MessageRow } from "@spector/core/messages";
import { useParams, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { reportPresence } from "@/server/messages/actions";

/*
 * One live stream per tab (/api/messages/live), opened by Messages' layout for the open conversation. The open
 * conversation subscribes to its messages; the sidebar reloads when another conversation gets one; typing and
 * presence are shared. EventSource reconnects by itself and resumes from the last cursor, so a laptop that slept
 * gets everything it missed, once (the conversation merges by id).
 */

export interface LiveMessage {
  message: MessageRow;
  authorName: string | null;
}

export type Presence = Record<string, "active" | "away">;

interface LiveApi {
  typing: { id: string; name: string }[];
  presence: Presence;
  subscribe: (fn: (m: LiveMessage) => void) => () => void;
}

const LiveContext = createContext<LiveApi>({ typing: [], presence: {}, subscribe: () => () => {} });

export const useLive = () => useContext(LiveContext);

const AWAY_AFTER_MS = 10 * 60_000;
const REPORT_EVERY_MS = 30_000;

export function LiveProvider({ children }: { children: React.ReactNode }) {
  const { channel } = useParams<{ channel?: string }>();
  const router = useRouter();
  const [typing, setTyping] = useState<LiveApi["typing"]>([]);
  const [presence, setPresence] = useState<Presence>({});
  const listeners = useRef(new Set<(m: LiveMessage) => void>());
  const cursor = useRef<string | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const subscribe = useCallback((fn: (m: LiveMessage) => void) => {
    listeners.current.add(fn);
    return () => listeners.current.delete(fn);
  }, []);

  useEffect(() => {
    const id = channel && /^[0-9a-f-]{36}$/i.test(channel) ? channel : "";
    // Where to pick up is always a time the server gave: this device's clock may be wrong.
    const since = cursor.current ? `&since=${encodeURIComponent(cursor.current)}` : "";
    const source = new EventSource(`/api/messages/live?channel=${id}${since}`);
    const track = (e: MessageEvent) => {
      if (e.lastEventId) cursor.current = e.lastEventId;
    };
    source.addEventListener("ready", track);
    source.addEventListener("message", (e) => {
      track(e);
      const data = JSON.parse(e.data) as LiveMessage;
      for (const fn of listeners.current) fn(data);
    });
    source.addEventListener("activity", (e) => {
      track(e);
      // Another conversation got a message: the sidebar's counts reload, once for a burst.
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      // Offline, a refresh that can't be fetched becomes a full page load of an error page: it waits for the next one.
      refreshTimer.current = setTimeout(() => navigator.onLine && router.refresh(), 300);
    });
    source.addEventListener("typing", (e) => setTyping((JSON.parse(e.data) as { people: LiveApi["typing"] }).people));
    source.addEventListener("presence", (e) => {
      const people = (JSON.parse(e.data) as { people: { id: string; state: "active" | "away" }[] }).people;
      setPresence(Object.fromEntries(people.map((p) => [p.id, p.state])));
    });
    return () => {
      source.close();
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      setTyping([]);
    };
  }, [channel, router]);

  // Presence: active while the tab is in use, away after ten minutes without input or while it's hidden.
  useEffect(() => {
    let lastInput = Date.now();
    let reported: "active" | "away" | null = null;
    const state = () => (document.visibilityState === "visible" && Date.now() - lastInput < AWAY_AFTER_MS ? "active" : "away");
    const report = (force = false) => {
      const s = state();
      if (!force && s === reported) return;
      reported = s;
      // A report that can't be sent (offline) is sent again with the next one.
      void reportPresence(s).catch(() => undefined);
    };
    const onInput = () => {
      lastInput = Date.now();
      if (reported !== "active") report();
    };
    const onVisibility = () => report();
    report(true);
    const every = setInterval(() => report(true), REPORT_EVERY_MS);
    window.addEventListener("pointerdown", onInput);
    window.addEventListener("keydown", onInput);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(every);
      window.removeEventListener("pointerdown", onInput);
      window.removeEventListener("keydown", onInput);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return <LiveContext.Provider value={{ typing, presence, subscribe }}>{children}</LiveContext.Provider>;
}

/** "Priya is typing…", "Priya and Sam are typing…", then "Several people are typing…". */
export function typingLine(people: { name: string }[]): string | null {
  const first = (n: string) => n.split(" ")[0] ?? n;
  if (people.length === 0) return null;
  if (people.length === 1) return `${first(people[0]!.name)} is typing…`;
  if (people.length === 2) return `${first(people[0]!.name)} and ${first(people[1]!.name)} are typing…`;
  return "Several people are typing…";
}
