"use client";

import type { MessageRow } from "@spector/core/messages";
import { useParams, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { reportPresence } from "@/server/messages/actions";
import { somethingCame } from "./notices";

/*
 * One live stream per tab (/api/messages/live), held by Messages' layout. The conversation on screen says which one
 * to follow and from when (the Threads view, which ones); the sidebar reloads when another conversation gets a message;
 * typing, presence and statuses are shared. EventSource reconnects by itself and resumes from the last cursor, so a
 * laptop that slept gets everything it missed, once (the conversation merges by id). What's told outside the page is
 * the notifier's (notices.ts), which hears from here when something came.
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

/** Whether someone is here, and the status they set. Before the database has statuses, only whether they're here. */
export interface PersonState {
  state: "active" | "away";
  /** They said so themselves, whether they're here or not. */
  away?: boolean | null;
  emoji?: string | null;
  text?: string | null;
  clearsAt?: string | null;
  /** Their notifications are paused until then. */
  pausedUntil?: string | null;
}

export type Presence = Record<string, PersonState>;

interface Typing {
  channel: string;
  people: { id: string; name: string }[];
}

interface Followed {
  /** A conversation's id, or several with commas between. */
  channel: string;
  /** How far the conversation has got, as a time the server gave. The stream starts there and moves it along. */
  upTo: { current: string };
  onMessage: (m: LiveMessage) => void;
  /** These of them aren't yours to read anymore, or went into another. */
  onClosed: (channels: string[]) => void;
}

interface LiveApi {
  /** Who is typing in the conversation being followed. */
  typing: Typing;
  presence: Presence;
  /** Whether you're here, as this tab sees it: known before anyone is told. */
  here: PersonState["state"];
  /** Brings conversations everything that changed after `upTo`, until the function it returns is called. */
  follow: (channels: string, upTo: Followed["upTo"], onMessage: Followed["onMessage"], onClosed: Followed["onClosed"]) => () => void;
  /** Reads the page again, for the sidebar's and the rail's counts: once for a burst. */
  reload: () => void;
  /** The last this window has shown, given when its page was read: then, or when a message came to what's on screen since. */
  shownTo: (asOf: string) => string;
  /** Says which mark of what you've read the counts on the page have (readsMark). */
  countedAt: (reads: string | null) => void;
}

const NOBODY: Typing = { channel: "", people: [] };

const LiveContext = createContext<LiveApi>({ typing: NOBODY, presence: {}, here: "active", follow: () => () => {}, reload: () => {}, shownTo: (asOf) => asOf, countedAt: () => {} });

export const useLive = () => useContext(LiveContext);

const AWAY_AFTER_MS = 10 * 60_000;
const REPORT_EVERY_MS = 30_000;
const REOPEN_AFTER_MS = 3_000;
const REOPEN_AT_MOST_MS = 60_000;
/** Long enough for the window you read something in to have read its own counts again. */
const READ_HERE_MS = 600;

const later = (a: string, b: string | null) => (b && Date.parse(b) > Date.parse(a) ? b : a);

export function LiveProvider({ children }: { children: React.ReactNode }) {
  const { channel } = useParams<{ channel?: string }>();
  const router = useRouter();
  const [typing, setTyping] = useState<Typing>(NOBODY);
  const [presence, setPresence] = useState<Presence>({});
  const [here, setHere] = useState<PersonState["state"]>("active");
  /** What the stream follows: the conversation on screen, or the last one there was. */
  const [followed, setFollowed] = useState<Followed | null>(null);
  /** The conversation listening now. None while the last one is hidden and the next isn't here yet. */
  const listening = useRef<Followed | null>(null);
  const cursor = useRef<string | null>(null);
  const failures = useRef(0);
  /** When the newest message that came to what was on screen was sent. */
  const newest = useRef<string | null>(null);
  const shownTo = useCallback((asOf: string) => later(asOf, newest.current), []);
  /** The due reminders this tab last heard of: each new stream says them again. */
  const due = useRef("");
  const [reopened, setReopened] = useState(0);

  const follow = useCallback<LiveApi["follow"]>((id, upTo, onMessage, onClosed) => {
    const mine: Followed = { channel: id, upTo, onMessage, onClosed };
    listening.current = mine;
    setFollowed(mine);
    return () => {
      if (listening.current === mine) listening.current = null;
    };
  }, []);

  const reloading = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reload = useCallback(() => {
    clearTimeout(reloading.current);
    // Offline, a refresh that can't be fetched becomes a full page load of an error page: it waits for the next one.
    reloading.current = setTimeout(() => navigator.onLine && router.refresh(), 300);
  }, [router]);
  // What you've read, as the server says it and as the counts on the page have it. They differ when it was read in
  // another window, or on another device.
  const reads = useRef<{ there: string | null; here: string | null }>({ there: null, here: null });
  const catchingUp = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const catchUp = useCallback(() => {
    clearTimeout(catchingUp.current);
    catchingUp.current = setTimeout(() => {
      const { there, here } = reads.current;
      if (there && here && there !== here) reload();
    }, READ_HERE_MS);
  }, [reload]);
  const countedAt = useCallback<LiveApi["countedAt"]>(
    (mark) => {
      const first = !reads.current.here;
      reads.current.here = mark;
      if (first) catchUp();
    },
    [catchUp],
  );
  useEffect(
    () => () => {
      clearTimeout(reloading.current);
      clearTimeout(catchingUp.current);
    },
    [],
  );

  // The address names a conversation that isn't here yet: it says where to start from when it is.
  const waiting = !followed && Boolean(channel);
  useEffect(() => {
    if (waiting) return;
    // Where to pick up is always a time the server gave: this device's clock may be wrong.
    const since = followed ? followed.upTo.current : cursor.current;
    const source = new EventSource(`/api/messages/live?channel=${followed?.channel ?? ""}${since ? `&since=${encodeURIComponent(since)}` : ""}`);
    let reopenTimer: ReturnType<typeof setTimeout> | undefined;
    const onScreen = () => followed !== null && listening.current === followed;
    const track = (e: MessageEvent) => {
      if (!e.lastEventId) return;
      cursor.current = e.lastEventId;
      if (onScreen()) followed!.upTo.current = e.lastEventId;
    };
    source.addEventListener("ready", (e) => {
      failures.current = 0;
      track(e);
    });
    source.addEventListener("message", (e) => {
      // Off the screen, a conversation takes nothing in: it gets this from its own place when it's back.
      if (onScreen()) {
        const came = JSON.parse(e.data) as LiveMessage;
        followed!.onMessage(came);
        newest.current = later(came.message.createdAt, newest.current);
      } else reload();
      track(e);
      somethingCame();
    });
    source.addEventListener("activity", (e) => {
      track(e);
      reload();
      somethingCame();
    });
    // A conversation's page says it isn't theirs to read anymore, or goes on to where its messages went. A view of
    // several lets go of it at once.
    source.addEventListener("closed", (e) => {
      if (onScreen()) followed!.onClosed((JSON.parse(e.data) as { channels: string[] }).channels);
      reload();
    });
    source.addEventListener("read", (e) => {
      reads.current.there = (JSON.parse(e.data) as { mark: string }).mark;
      catchUp();
    });
    source.addEventListener("typing", (e) => setTyping({ channel: followed?.channel ?? "", people: (JSON.parse(e.data) as { people: Typing["people"] }).people }));
    source.addEventListener("presence", (e) => {
      const people = (JSON.parse(e.data) as { people: ({ id: string } & PersonState)[] }).people;
      setPresence(Object.fromEntries(people.map((p) => [p.id, p])));
    });
    source.addEventListener("reminder", (e) => {
      if (e.data === due.current) return;
      due.current = e.data as string;
      reload();
      somethingCame();
    });
    source.addEventListener("error", () => {
      // The browser reconnects after a drop, but gives up for good on an error page (a restart, a deploy).
      if (source.readyState !== EventSource.CLOSED) return;
      reopenTimer = setTimeout(() => setReopened((n) => n + 1), Math.min(REOPEN_AT_MOST_MS, REOPEN_AFTER_MS * 2 ** failures.current++));
    });
    return () => {
      source.close();
      clearTimeout(reopenTimer);
      setTyping(NOBODY);
    };
  }, [followed, waiting, reopened, router, reload, catchUp]);

  // Presence: active while the tab is in use, away after ten minutes without input or while it's hidden.
  useEffect(() => {
    let lastInput = Date.now();
    let reported: "active" | "away" | null = null;
    const state = () => (document.visibilityState === "visible" && Date.now() - lastInput < AWAY_AFTER_MS ? "active" : "away");
    const report = (force = false) => {
      const s = state();
      if (!force && s === reported) return;
      reported = s;
      setHere(s);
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

  return <LiveContext.Provider value={{ typing, presence, here, follow, reload, shownTo, countedAt }}>{children}</LiveContext.Provider>;
}

/** "Priya is typing…", "Priya and Sam are typing…", then "Several people are typing…". */
export function typingLine(people: { name: string }[]): string | null {
  const first = (n: string) => n.split(" ")[0] ?? n;
  if (people.length === 0) return null;
  if (people.length === 1) return `${first(people[0]!.name)} is typing…`;
  if (people.length === 2) return `${first(people[0]!.name)} and ${first(people[1]!.name)} are typing…`;
  return "Several people are typing…";
}
