"use client";

import type { Notice, Notices } from "@/server/messages/notices";
import { desktopState, showDesktop } from "./desktop";
import { keep, onKeptElsewhere, readKept } from "./kept";
import { setWaiting } from "./waiting";

/*
 * Tells the signed-in person of new messages, on whichever page of Spector is open. One of the browser's tabs asks the
 * server every little while what's new to them and how much waits; the others read what it was told. Which messages are
 * worth telling of is the server's to decide (server/messages/notices.ts), and so are reminders that are due. A message
 * in the conversation in front of them isn't told of. A tab that's on Messages shows what there is to tell, so a click
 * opens it there; from any other page it opens beside that one, which may have something half-written on it.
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
  /** And when they paused, while they're paused: reminders that are due from then on wait until it's over. */
  due: string | null;
  waiting: number;
  told: string[];
}

function kept(me: string): Kept {
  const { now, due, waiting, told } = (readKept(me, KEPT) ?? {}) as Partial<Record<keyof Kept, unknown>>;
  const time = (at: unknown) => (typeof at === "string" && !Number.isNaN(Date.parse(at)) ? at : null);
  return {
    now: time(now),
    due: time(due),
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

/** What the browser's tabs say to each other. Those on Messages answer which conversation is in front in them, if any. */
type Said = { news: true } | { whoIsInFront: string } | { asked: string; tab: string; inFront: string | null } | { show: Notice[]; tab: string };

const open = () => (typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("spector-messages"));

let mine: BroadcastChannel | null = null;
/** Something came, by the live stream: the tab that asks does so soon. */
export function somethingCame(): void {
  mine ??= open();
  mine?.postMessage({ news: true } satisfies Said);
}

const onMessages = () => /^\/messages(\/|$)/.test(location.pathname);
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
  const goTo = (href: string) => {
    // A page that can't be fetched would take this one away.
    if (navigator.onLine && (onMessages() || !window.open(href, "_blank"))) go(href);
  };
  const show = (notices: Notice[]) => {
    for (const n of notices) showDesktop({ title: n.title, body: n.body, tag: `message-${n.key}`, onOpen: () => goTo(`/messages/${n.channelId}?m=${n.messageId}`) });
  };

  const thisTab = crypto.randomUUID();
  /** The other tabs that are on Messages, and what's in front in them, for each time it was asked. */
  const answers = new Map<string, Map<string, string | null>>();
  const onSaid = ({ data }: MessageEvent<Said>) => {
    if ("news" in data) hurry(AFTER_NEWS_MS);
    else if ("whoIsInFront" in data) {
      if (onMessages()) tabs?.postMessage({ asked: data.whoIsInFront, tab: thisTab, inFront: inFront() } satisfies Said);
    } else if ("asked" in data) answers.get(data.asked)?.set(data.tab, data.inFront);
    else if (data.tab === thisTab) show(data.show);
  };
  tabs?.addEventListener("message", onSaid);

  const others = async (): Promise<Map<string, string | null>> => {
    const found = new Map<string, string | null>();
    if (!tabs) return found;
    const asked = crypto.randomUUID();
    answers.set(asked, found);
    tabs.postMessage({ whoIsInFront: asked } satisfies Said);
    await new Promise((r) => setTimeout(r, ANSWERS_WITHIN_MS));
    answers.delete(asked);
    return found;
  };
  const tell = async (notices: Notice[]) => {
    const here = inFront();
    const there = here ? new Map<string, string | null>() : await others();
    const seen = [here, ...there.values()];
    const fresh = notices.filter((n) => n.reminder || !seen.includes(n.channelId));
    const [tab] = there.keys();
    if (tab && !onMessages()) tabs!.postMessage({ show: fresh, tab } satisfies Said);
    else show(fresh);
  };
  /** False when they're signed out: there's nobody to ask for. */
  const ask = async (): Promise<boolean> => {
    if (!navigator.onLine) return true;
    const { now, due, told } = kept(me);
    const res = await fetch(`/api/messages/notices${now ? `?${new URLSearchParams({ since: now, ...(due && { due }) })}` : ""}`, { cache: "no-store", signal });
    if (res.status === 401) return false;
    if (!res.ok) return true;
    const said = (await res.json()) as Notices;
    const fresh = said.notices.filter((n) => !told.includes(n.key));
    keep(me, KEPT, { now: said.now, due: said.paused ? (due ?? now ?? said.now) : null, waiting: said.waiting, told: [...told, ...fresh.map((n) => n.key)].slice(-MOST_TOLD) } satisfies Kept);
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
  // The first tab has the lock, and asks. When it closes, the next one does. It's not the lock the outbox sends under
  // (outbox.ts): this one is held for as long as the tab is open, and nothing would ever be sent.
  if (navigator.locks) void navigator.locks.request(`spector-notices:${me}`, { signal }, askOnAndOn).catch(() => undefined);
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
