import { toMarkup, type MessageRow } from "@spector/core/messages";
import { useEffect, useSyncExternalStore } from "react";
import type { PostBody } from "@/server/messages/write";
import { keep, namesKept, onKeptElsewhere, readKept, UNSENT } from "./kept";

/*
 * What someone wrote that the server doesn't have yet. It's kept in the browser until the server has it, and goes out
 * in the order it was written, one message at a time and from one tab at a time. Without a connection it all waits,
 * and goes once there is one, after a reload too. What the server refuses is marked for its author to retry or delete,
 * and what comes after it goes on.
 *
 * Sending one again is safe, so an answer that's lost costs nothing: message_post keeps one of each client_msg_id.
 */

export interface Unsent {
  row: MessageRow;
  /** Why it wasn't sent. Without one, it's still on its way. */
  error?: string;
}

/** Why nothing goes out: this device is offline, Spector doesn't answer, or its author is signed out. */
export type Stopped = "offline" | "unreachable" | "signed-out" | null;

export interface OutboxState {
  /** In the order it was written. */
  unsent: readonly Unsent[];
  stopped: Stopped;
}

export interface Outbox {
  state: () => OutboxState;
  subscribe: (changed: () => void) => () => void;
  /** Sends what was left here, and from then on what's posted. Once is enough. */
  start: () => void;
  /** Keeps a message and sends it. Resolves to what the server stored, or to null if it's refused, or deleted first. */
  post: (row: MessageRow) => Promise<MessageRow | null>;
  /** Lets a message go: its author deleted it. */
  drop: (clientMsgId: string) => void;
  /** Tries now, not when the wait is over. */
  now: () => void;
  /** Tells of each message this tab sent, as it's stored, before it leaves the list. */
  onStored: (tell: (row: MessageRow) => void) => () => void;
}

/** What came of a send: the stored message, a refusal, or a reason to wait. "failing": Spector answered, and broke on this one. */
export type Answer = { stored: MessageRow } | { refused: string } | { wait: "unreachable" | "signed-out" | "failing" };

const TIMEOUT_MS = 30_000;
const RETRY_MS = 2_000;
const RETRY_AT_MOST_MS = 60_000;
/** A message Spector breaks on is held back after this many tries, so the others get past it. */
const MOST_TRIES = 6;
/** Longer than this and it may not be what its author would say now: they send it, or don't. */
const TOO_LATE_MS = 24 * 3_600_000;
const TOO_LATE = "It waited here for more than a day, so read it over first.";
/** Browsers take 64 KB in all of requests that outlive the page, and a character can be three bytes. */
const KEEPALIVE_MAX = 20_000;

const NOTHING: OutboxState = { unsent: [], stopped: null };
/** What stops the next one, as far as this device knows. */
const idle = (): Stopped => (navigator.onLine ? null : "offline");

async function send(from: string, m: MessageRow): Promise<Answer> {
  const body = JSON.stringify({
    from,
    channel: m.channelId,
    typed: m.typed ?? toMarkup(m.body),
    clientMsgId: m.clientMsgId!,
    files: m.files?.map((f) => f.id) ?? [],
    reply: m.threadParentId ? { to: m.threadParentId, alsoInChannel: Boolean(m.alsoInChannel) } : null,
  } satisfies PostBody);
  try {
    const res = await fetch("/api/messages/post", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      // Closing the tab right after Enter still sends it.
      keepalive: body.length < KEEPALIVE_MAX,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401) return { wait: "signed-out" };
    // Away (503), or something on the way to it is: nothing is wrong with the message, however long that lasts.
    if (res.status > 500) return { wait: "unreachable" };
    if (res.status === 500) return { wait: "failing" };
    const said = (await res.json()) as Partial<{ ok: boolean; data: MessageRow; error: string }> | null;
    if (said?.ok === true && said.data?.id) return { stored: said.data };
    if (said?.ok === false && said.error) return { refused: said.error };
  } catch {
    // No connection, or no answer in time.
  }
  // Or an answer that isn't Spector's (a hotel's sign-in page).
  return { wait: "unreachable" };
}

/** What's kept could be anything by now: only what can still be sent and shown counts. */
function asUnsent(kept: unknown): Unsent | null {
  const { row, error } = (kept ?? {}) as Partial<Unsent>;
  if (!row || typeof row.clientMsgId !== "string" || typeof row.channelId !== "string" || typeof row.bodyText !== "string" || !Array.isArray(row.body?.content) || Number.isNaN(Date.parse(row.createdAt))) return null;
  return typeof error === "string" ? { row: { ...row, pending: "failed" }, error } : { row: { ...row, pending: "sending" } };
}

/** One tab sends at a time, so what's written in two of them goes in order too. Without locks each sends what it sees. */
async function oneTab(userId: string, work: () => Promise<void>): Promise<void> {
  if (typeof navigator.locks === "undefined") await work();
  else await navigator.locks.request(`spector-messages:${userId}`, work);
}

export function createOutbox(userId: string, sender: (m: MessageRow) => Promise<Answer> = (m) => send(userId, m)): Outbox {
  /** What the browser wouldn't keep, being full or having storage blocked: it lasts as long as the page. */
  const here = new Map<string, Unsent>();
  /** Sent or deleted. A copy the browser didn't let go of isn't sent again. */
  const gone = new Set<string>();
  const waiting = new Map<string, (stored: MessageRow | null) => void>();
  const tries = new Map<string, number>();
  const listeners = new Set<() => void>();
  const told = new Set<(row: MessageRow) => void>();
  let state = NOTHING;
  let started = false;
  let sending = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const read = (): Unsent[] => {
    const kept = namesKept(userId, UNSENT).flatMap((name) => asUnsent(readKept(userId, name)) ?? []);
    const byId = new Map([...kept.map((u) => [u.row.clientMsgId!, u] as const), ...here]);
    for (const id of gone) byId.delete(id);
    return [...byId.values()].sort((a, b) => Date.parse(a.row.createdAt) - Date.parse(b.row.createdAt));
  };
  const change = (to: Partial<OutboxState>) => {
    state = { ...state, ...to };
    for (const changed of listeners) changed();
  };
  const put = (u: Unsent) => {
    const id = u.row.clientMsgId!;
    if (keep(userId, UNSENT + id, u)) here.delete(id);
    else here.set(id, u);
  };
  /** It's done with, one way or the other. */
  const settle = (id: string, stored: MessageRow | null) => {
    tries.delete(id);
    waiting.get(id)?.(stored);
    waiting.delete(id);
  };
  const remove = (id: string, stored: MessageRow | null) => {
    gone.add(id);
    here.delete(id);
    keep(userId, UNSENT + id, null);
    settle(id, stored);
    change({ unsent: read() });
  };
  /** Marks one as not sent. One that's no longer kept stays gone: it was deleted, or someone signed out. */
  const refuse = (id: string, error: string) => {
    const u = read().find((x) => x.row.clientMsgId === id);
    if (u) put({ row: u.row, error });
    settle(id, null);
    change({ unsent: read() });
  };

  /** Sends what's waiting until there's none, or nothing goes through. */
  const sendAll = async (): Promise<Stopped> => {
    for (;;) {
      const next = read().find((u) => !u.error)?.row;
      if (!next) return null;
      const id = next.clientMsgId!;
      if (Date.now() - Date.parse(next.createdAt) > TOO_LATE_MS) {
        refuse(id, TOO_LATE);
        continue;
      }
      const answer = await sender(next);
      if ("stored" in answer) {
        failures = 0;
        for (const tell of told) tell(answer.stored);
        remove(id, answer.stored);
      } else if ("refused" in answer) {
        refuse(id, answer.refused);
      } else {
        if (!navigator.onLine) return "offline";
        if (answer.wait !== "failing") return answer.wait;
        const n = (tries.get(id) ?? 0) + 1;
        tries.set(id, n);
        if (n < MOST_TRIES) return "unreachable";
        refuse(id, "Spector couldn’t save it.");
      }
    }
  };
  const run = async () => {
    if (sending) return;
    sending = true;
    clearTimeout(timer);
    let stopped: Stopped = "unreachable";
    await oneTab(userId, async () => {
      stopped = await sendAll();
    }).catch(() => undefined);
    sending = false;
    if (stopped) timer = setTimeout(run, Math.min(RETRY_AT_MOST_MS, RETRY_MS * 2 ** failures++));
    // Written while the last look was over.
    else if (read().some((u) => !u.error)) void run();
    change({ stopped: stopped ?? idle() });
  };
  const now = () => {
    failures = 0;
    void run();
  };

  return {
    state: () => state,
    subscribe: (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    onStored: (tell) => {
      told.add(tell);
      return () => told.delete(tell);
    },
    start: () => {
      if (started) return;
      started = true;
      window.addEventListener("online", now);
      window.addEventListener("offline", () => change({ stopped: "offline" }));
      onKeptElsewhere(userId, UNSENT, () => {
        const unsent = read();
        for (const id of waiting.keys()) if (!unsent.some((u) => u.row.clientMsgId === id)) settle(id, null);
        change({ unsent });
        // The tab it was written in may have closed on it.
        void run();
      });
      change({ unsent: read() });
      void run();
    },
    post: (row) => {
      const id = row.clientMsgId!;
      gone.delete(id);
      tries.delete(id);
      waiting.get(id)?.(null);
      const stored = new Promise<MessageRow | null>((resolve) => waiting.set(id, resolve));
      put({ row });
      change({ unsent: read() });
      void run();
      return stored;
    },
    drop: (id) => {
      remove(id, null);
      // With nothing left to send, nothing is stopped.
      if (!state.unsent.some((u) => !u.error)) change({ stopped: idle() });
    },
    now,
  };
}

const boxes = new Map<string, Outbox>();

/** Someone's outbox in this tab: one, whatever shows it. The server draws with an empty one. */
export function outboxOf(userId: string): Outbox {
  const box = boxes.get(userId) ?? createOutbox(userId);
  if (typeof window !== "undefined") boxes.set(userId, box);
  return box;
}

/** Someone's outbox, sending from here on, and what's in it. */
export function useOutbox(userId: string): OutboxState & { outbox: Outbox } {
  const outbox = outboxOf(userId);
  const state = useSyncExternalStore(outbox.subscribe, outbox.state, () => NOTHING);
  useEffect(() => outbox.start(), [outbox]);
  return { ...state, outbox };
}
