"use client";

import type { Notice, Notices } from "@/server/messages/notices";
import { desktopState, showDesktop } from "./desktop";
import { keep, onKeptElsewhere, readKept } from "./kept";
import { setWaiting } from "./waiting";

/*
 * Tells the signed-in person of new messages, on whichever page of Spector is open. One of the browser's tabs asks the
 * server every little while what's new to them and how much waits; the others read what it was told. Which messages are
 * worth telling of is the server's to decide (server/messages/notices.ts), and so are reminders that are due. A message
 * in the conversation in front of them isn't told of.
 */

const KEPT = "notices";
/** Nothing is told of twice, though the server is asked from a little before the last time. */
const MOST_TOLD = 50;
/** Where a notification can be shown, news is worth asking for more often than a number is. */
const EVERY_MS = { granted: 20_000, else: 60_000 };
/** Long enough for a message on screen to be read before it's asked about. */
const AFTER_NEWS_MS = 1_500;
const ANSWERS_WITHIN_MS = 150;

interface Kept {
  /** The server's time when it was last asked. */
  now: string | null;
  waiting: number;
  told: string[];
}

function kept(me: string): Kept {
  const { now, waiting, told } = (readKept(me, KEPT) ?? {}) as Partial<Record<keyof Kept, unknown>>;
  return {
    now: typeof now === "string" && !Number.isNaN(Date.parse(now)) ? now : null,
    waiting: typeof waiting === "number" && waiting > 0 ? waiting : 0,
    told: Array.isArray(told) ? told.filter((id) => typeof id === "string") : [],
  };
}

/** How much waits, as the page knows it before the server is asked again. */
export function waitingNow(me: string, waiting: number): void {
  const was = kept(me);
  if (was.waiting !== waiting) keep(me, KEPT, { ...was, waiting });
  setWaiting(waiting);
}

/** What the browser's tabs say to each other. */
type Said = { news: true } | { whoIsInFront: string } | { inFront: string; asked: string };

const open = () => (typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("spector-messages"));

let mine: BroadcastChannel | null = null;
/** Something came, by the live stream: the tab that asks does so soon. */
export function somethingCame(): void {
  mine ??= open();
  mine?.postMessage({ news: true } satisfies Said);
}

/** The conversation this tab shows, when it's the window being used. */
const inFront = (): string | null => (document.visibilityState === "visible" && document.hasFocus() ? (/^\/messages\/([0-9a-f-]{36})$/i.exec(location.pathname)?.[1] ?? null) : null);

/** Starts asking, and telling, until the function it gives back is called. */
export function watchNotices(me: string, go: (href: string) => void): () => void {
  const stop = new AbortController();
  const { signal } = stop;
  const tabs = open();
  /** Ends the wait for the next time; there's none while it's being asked. */
  let wake: (() => void) | null = null;
  /** Something came while it was being asked: it's asked again right after. */
  let again = false;
  let soon: ReturnType<typeof setTimeout> | undefined;
  const hurry = (ms = 0) => {
    clearTimeout(soon);
    soon = setTimeout(() => (wake ? wake() : (again = true)), ms);
  };
  const answers = new Map<string, Set<string>>();
  const onSaid = ({ data }: MessageEvent<Said>) => {
    if ("news" in data) hurry(AFTER_NEWS_MS);
    else if ("whoIsInFront" in data) {
      const channel = inFront();
      if (channel) tabs?.postMessage({ inFront: channel, asked: data.whoIsInFront } satisfies Said);
    } else answers.get(data.asked)?.add(data.inFront);
  };
  tabs?.addEventListener("message", onSaid);

  /** The conversations in front of them, in this tab or in another window. */
  const looking = async (): Promise<Set<string>> => {
    const here = inFront();
    const found = new Set(here ? [here] : []);
    if (!tabs || here) return found;
    const asked = crypto.randomUUID();
    answers.set(asked, found);
    tabs.postMessage({ whoIsInFront: asked } satisfies Said);
    await new Promise((r) => setTimeout(r, ANSWERS_WITHIN_MS));
    answers.delete(asked);
    return found;
  };
  const tell = async (notices: Notice[]) => {
    const seen = await looking();
    for (const n of notices)
      if (n.reminder || !seen.has(n.channelId)) showDesktop({ title: n.title, body: n.body, tag: `message-${n.key}`, onOpen: () => go(`/messages/${n.channelId}?m=${n.messageId}`) });
  };
  /** False when they're signed out: there's nobody to ask for. */
  const ask = async (): Promise<boolean> => {
    if (!navigator.onLine) return true;
    const { now, told } = kept(me);
    const res = await fetch(`/api/messages/notices${now ? `?since=${encodeURIComponent(now)}` : ""}`, { cache: "no-store", signal });
    if (res.status === 401) return false;
    if (!res.ok) return true;
    const said = (await res.json()) as Notices;
    const fresh = said.notices.filter((n) => !told.includes(n.key));
    keep(me, KEPT, { now: said.now, waiting: said.waiting, told: [...told, ...fresh.map((n) => n.key)].slice(-MOST_TOLD) } satisfies Kept);
    setWaiting(said.waiting);
    if (fresh.length && desktopState() === "granted") await tell(fresh);
    return true;
  };
  const nextTime = () =>
    new Promise<void>((next) => {
      const come = () => {
        clearTimeout(timer);
        wake = null;
        again = false;
        next();
      };
      const timer = setTimeout(come, desktopState() === "granted" ? EVERY_MS.granted : EVERY_MS.else);
      wake = come;
      if (again || signal.aborted) come();
    });
  const askOnAndOn = async () => {
    while (!signal.aborted) {
      // Not reached, or an answer that makes no sense: it's asked again the next time.
      if (!(await ask().catch(() => true))) return;
      await nextTime();
    }
  };

  setWaiting(kept(me).waiting);
  const offKept = onKeptElsewhere(me, KEPT, () => setWaiting(kept(me).waiting));
  const onBack = () => document.visibilityState === "visible" && hurry();
  window.addEventListener("online", onBack);
  document.addEventListener("visibilitychange", onBack);
  // The first tab has the lock, and asks. When it closes, the next one does.
  if (navigator.locks) void navigator.locks.request(`spector-messages:${me}`, { signal }, askOnAndOn).catch(() => undefined);
  else void askOnAndOn();
  return () => {
    stop.abort();
    wake?.();
    clearTimeout(soon);
    offKept();
    window.removeEventListener("online", onBack);
    document.removeEventListener("visibilitychange", onBack);
    tabs?.close();
  };
}
