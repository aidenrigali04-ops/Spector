"use client";

import type { MessageRow } from "@spector/core/messages";
import { useParams, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { reportPresence } from "@/server/messages/actions";

/*
 * One live stream per tab (/api/messages/live), held by Messages' layout. The conversation on screen says which one
 * to follow and from when; the sidebar reloads when another conversation gets a message; typing and presence are
 * shared. EventSource reconnects by itself and resumes from the last cursor, so a laptop that slept gets everything
 * it missed, once (the conversation merges by id).
 *
 * Each conversation keeps its own place, because Next keeps the last few mounted but hidden: coming back to one shows
 * it as it was left, and its stream brings what changed there since, however far the others have moved on. And the
 * conversation starts the stream itself, so nothing arrives before it is listening.
 */

export interface LiveMessage {
  message: MessageRow;
  /** Everyone the message names: its author and who reacted. */
  people: { id: string; name: string }[];
}

export type Presence = Record<string, "active" | "away">;

interface Typing {
  channel: string;
  people: { id: string; name: string }[];
}

interface Followed {
  channel: string;
  /** How far the conversation has got, as a time the server gave. The stream starts there and moves it along. */
  upTo: { current: string };
  onMessage: (m: LiveMessage) => void;
}

interface LiveApi {
  /** Who is typing in the conversation being followed. */
  typing: Typing;
  presence: Presence;
  /** Brings a conversation everything that changed after `upTo`, until the function it returns is called. */
  follow: (channel: string, upTo: Followed["upTo"], onMessage: Followed["onMessage"]) => () => void;
}

const NOBODY: Typing = { channel: "", people: [] };

const LiveContext = createContext<LiveApi>({ typing: NOBODY, presence: {}, follow: () => () => {} });

export const useLive = () => useContext(LiveContext);

const AWAY_AFTER_MS = 10 * 60_000;
const REPORT_EVERY_MS = 30_000;
const REOPEN_AFTER_MS = 3_000;
const REOPEN_AT_MOST_MS = 60_000;

export function LiveProvider({ children }: { children: React.ReactNode }) {
  const { channel } = useParams<{ channel?: string }>();
  const router = useRouter();
  const [typing, setTyping] = useState<Typing>(NOBODY);
  const [presence, setPresence] = useState<Presence>({});
  /** What the stream follows: the conversation on screen, or the last one there was. */
  const [followed, setFollowed] = useState<Followed | null>(null);
  /** The conversation listening now. None while the last one is hidden and the next isn't here yet. */
  const listening = useRef<Followed | null>(null);
  const cursor = useRef<string | null>(null);
  const failures = useRef(0);
  const [reopened, setReopened] = useState(0);

  const follow = useCallback<LiveApi["follow"]>((id, upTo, onMessage) => {
    const mine: Followed = { channel: id, upTo, onMessage };
    listening.current = mine;
    setFollowed(mine);
    return () => {
      if (listening.current === mine) listening.current = null;
    };
  }, []);

  // The address names a conversation that isn't here yet: it says where to start from when it is.
  const waiting = !followed && Boolean(channel);
  useEffect(() => {
    if (waiting) return;
    // Where to pick up is always a time the server gave: this device's clock may be wrong.
    const since = followed ? followed.upTo.current : cursor.current;
    const source = new EventSource(`/api/messages/live?channel=${followed?.channel ?? ""}${since ? `&since=${encodeURIComponent(since)}` : ""}`);
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let reopenTimer: ReturnType<typeof setTimeout> | undefined;
    const here = () => followed !== null && listening.current === followed;
    const track = (e: MessageEvent) => {
      if (!e.lastEventId) return;
      cursor.current = e.lastEventId;
      if (here()) followed!.upTo.current = e.lastEventId;
    };
    // The sidebar's counts reload, once for a burst.
    const reloadSidebar = () => {
      clearTimeout(refreshTimer);
      // Offline, a refresh that can't be fetched becomes a full page load of an error page: it waits for the next one.
      refreshTimer = setTimeout(() => navigator.onLine && router.refresh(), 300);
    };
    source.addEventListener("ready", (e) => {
      failures.current = 0;
      track(e);
    });
    source.addEventListener("message", (e) => {
      // Off the screen, a conversation takes nothing in: it gets this from its own place when it's back.
      if (here()) followed!.onMessage(JSON.parse(e.data) as LiveMessage);
      else reloadSidebar();
      track(e);
    });
    source.addEventListener("activity", (e) => {
      track(e);
      reloadSidebar();
    });
    source.addEventListener("typing", (e) => setTyping({ channel: followed?.channel ?? "", people: (JSON.parse(e.data) as { people: Typing["people"] }).people }));
    source.addEventListener("presence", (e) => {
      const people = (JSON.parse(e.data) as { people: { id: string; state: "active" | "away" }[] }).people;
      setPresence(Object.fromEntries(people.map((p) => [p.id, p.state])));
    });
    source.addEventListener("error", () => {
      // The browser reconnects after a drop, but gives up for good on an error page (a restart, a deploy).
      if (source.readyState !== EventSource.CLOSED) return;
      reopenTimer = setTimeout(() => setReopened((n) => n + 1), Math.min(REOPEN_AT_MOST_MS, REOPEN_AFTER_MS * 2 ** failures.current++));
    });
    return () => {
      source.close();
      clearTimeout(refreshTimer);
      clearTimeout(reopenTimer);
      setTyping(NOBODY);
    };
  }, [followed, waiting, reopened, router]);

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

  return <LiveContext.Provider value={{ typing, presence, follow }}>{children}</LiveContext.Provider>;
}

/** "Priya is typing…", "Priya and Sam are typing…", then "Several people are typing…". */
export function typingLine(people: { name: string }[]): string | null {
  const first = (n: string) => n.split(" ")[0] ?? n;
  if (people.length === 0) return null;
  if (people.length === 1) return `${first(people[0]!.name)} is typing…`;
  if (people.length === 2) return `${first(people[0]!.name)} and ${first(people[1]!.name)} are typing…`;
  return "Several people are typing…";
}
