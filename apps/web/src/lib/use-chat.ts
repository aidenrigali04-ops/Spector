"use client";

import type { ChatEvent } from "@spector/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { readChatStream, STREAM_ERROR_COPY } from "./chat-stream-client";
import { applyChatEvent, newTurn, type Turn } from "./chat-turns";
import { scopeBody, type AgreementScope, type ChatScope } from "./chat-scope";
import type { ChatAsk } from "./composer-state";
import { sentWith } from "./smart/sent";

/**
 * A chat in the browser: the turns on screen, sending a question and reading its answer as it streams,
 * Retry for a turn that failed, and stopping when the page goes away. Also the hand-off that carries a
 * first question or a document from another page to a new chat, in memory only (Choice 5: document
 * text is never stored).
 */

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/**
 * `POST /api/chats/<id>/messages`: JSON for text, a form upload when the document is a file. `retry`: the
 * same question asked again after a failure, so the server keeps it once.
 */
export function postTurn(
  chatId: string,
  ask: ChatAsk,
  signal?: AbortSignal,
  fetchImpl: FetchLike = (u, i) => fetch(u, i),
  { retry = false }: { retry?: boolean } = {},
): Promise<Response> {
  const url = `/api/chats/${encodeURIComponent(chatId)}/messages`;
  const doc = ask.document;
  const sent = sentWith(ask);
  if (doc && "file" in doc) {
    const form = new FormData();
    form.set("text", ask.text);
    form.set("mode", ask.mode);
    if (retry) form.set("retry", "true");
    for (const id of ask.recall ?? []) form.append("recall", id);
    if (ask.focus) form.set("focus", JSON.stringify(ask.focus));
    if (sent.chips) form.set("chips", JSON.stringify(sent.chips));
    if (sent.reads) form.set("reads", JSON.stringify(sent.reads));
    if (sent.writes) form.set("writes", "true");
    form.set("file", doc.file, doc.name);
    return fetchImpl(url, { method: "POST", body: form, signal });
  }
  // A kept document (the chat's stored one, after a reload) goes as a flag: the server attaches it by its file.
  const document = doc && "kept" in doc ? { keepDocument: true } : doc ? { document: { name: doc.name, text: doc.text } } : {};
  const recall = ask.recall && ask.recall.length > 0 ? { recall: ask.recall } : {};
  const body = { text: ask.text, mode: ask.mode, ...document, ...(retry ? { retry: true } : {}), ...recall, ...(ask.focus ? { focus: ask.focus } : {}), ...sent };
  return fetchImpl(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
}

/**
 * `DELETE /api/chats/<id>/document`: the document chip was removed, so the server clears the chat's stored
 * document and its file. True once cleared; a failure is not shown (the next turn clears it too).
 */
export async function removeChatDocument(chatId: string, fetchImpl: FetchLike = (u, i) => fetch(u, i)): Promise<boolean> {
  try {
    return (await fetchImpl(`/api/chats/${encodeURIComponent(chatId)}/document`, { method: "DELETE" })).ok;
  } catch {
    return false;
  }
}

/** A turn stopped while the page is still open (a dropped or cancelled request). */
export const STOPPED_COPY = "This answer stopped before it finished. Please try again.";

export const START_CHAT_FAILED_COPY = "Spector couldn't start a chat. Please try again.";

/** `POST /api/chats`: a new chat on `scope` (unfiled, a client, a matter with its client, or an agreement), or the reason it couldn't start. */
export async function startChat(scope: ChatScope | AgreementScope, fetchImpl: FetchLike = (u, i) => fetch(u, i)): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  try {
    const res = await fetchImpl("/api/chats", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(scopeBody(scope)),
    });
    const body = (await res.json().catch(() => null)) as { id?: unknown; error?: unknown } | null;
    if (res.ok && typeof body?.id === "string") return { ok: true, id: body.id };
    return { ok: false, message: typeof body?.error === "string" ? body.error : START_CHAT_FAILED_COPY };
  } catch {
    return { ok: false, message: START_CHAT_FAILED_COPY };
  }
}

/** What a page hands a new chat: its first question, or a document to ask about. */
export interface HandOff {
  ask?: ChatAsk;
  document?: { name: string; text: string };
}

const handOffs = new Map<string, HandOff>();

export function handOff(chatId: string, h: HandOff): void {
  handOffs.set(chatId, h);
}

/** The hand-off for a chat, left in place (to render with); `takeHandOff` uses it up. */
export function peekHandOff(chatId: string): HandOff | null {
  return handOffs.get(chatId) ?? null;
}

/** The hand-off for a chat, once; null after that (or when there was none). */
export function takeHandOff(chatId: string): HandOff | null {
  const h = handOffs.get(chatId) ?? null;
  handOffs.delete(chatId);
  return h;
}

export interface UseChat {
  turns: Turn[];
  /** A turn is streaming: Send waits. */
  busy: boolean;
  /** Sends a question. False when a turn is already streaming. */
  send: (ask: ChatAsk) => Promise<boolean>;
  /** Asks a failed turn's question again, in its place, with the document as it was or as it reads now. */
  retry: (turnId: string, document?: ChatAsk["document"]) => void;
  /** Asks a turn's question again in its place, using the chat picked with Swap (`recall: [chatId]`). */
  swap: (turnId: string, chatId: string) => void;
  /** Stops the answer being written (the composer's stop button). What arrived stays, marked as stopped. */
  stop: () => void;
}

let nextLocal = 0;
/** A turn asked here has an id of its own; a stored one has its message's. */
const LOCAL = "turn-";
const localId = () => `${LOCAL}${++nextLocal}`;

/** A chat that couldn't be started (`startChat`): its reason is the turn's error, and Try again starts it again. */
export class StartChatError extends Error {}

/**
 * The chat's id, or how to get it: a chat started from Home is shown at once and made while its first question is
 * on its way, so its turns wait for the id here (`chatId()` makes the chat, once; after a failure, again).
 */
export type ChatIdSource = string | (() => Promise<string>);

/**
 * `initial`: its stored turns, the same array until they're read again. A chat shown in two places (its own page, beside
 * its agreement) can go on in the other one, so a new reading is shown; except one made while an answer was being
 * written here, or with nothing more than what was asked here since, which what's on screen is ahead of.
 * `first`: a question asked as the chat opens (Home's first question, in place). It is on screen, answering, from
 * the first render (no empty frame), and sent once the mount settles.
 */
export function useChat(chatId: ChatIdSource, initial: Turn[], first?: ChatAsk): UseChat {
  const [opening] = useState(() => (first ? { turnId: localId(), ask: first } : null));
  const [turns, setTurns] = useState<Turn[]>(() =>
    opening
      ? [...initial, newTurn(opening.turnId, { ...opening.ask, document: opening.ask.document?.name ?? null })]
      : initial,
  );
  const [busy, setBusy] = useState(opening !== null);
  const [read, setRead] = useState(initial);
  if (read !== initial && (read.length > 0 || initial.length > 0)) {
    setRead(initial);
    if (!busy && (initial.length > turns.length || !turns.some((t) => t.id.startsWith(LOCAL)))) setTurns(initial);
  }
  const live = useRef<AbortController | null>(null);
  /** Streams past their answer's `final`, still open only to deliver the next prompts and `facts` proposals. They no longer hold the chat. */
  const tails = useRef(new Set<AbortController>());
  const asks = useRef(new Map<string, ChatAsk>());

  // Leaving the page (or the chat) stops the answer: the server stops its checks too. The page isn't always gone:
  // Next keeps it for the browser's Back, and StrictMode runs the cleanup as it opens. So a turn stopped here says so.
  useEffect(() => {
    const open = tails.current;
    return () => {
      live.current?.abort();
      for (const tail of open) tail.abort();
    };
  }, []);

  const stream = useCallback(
    async (turnId: string, ask: ChatAsk, controller: AbortController, retry: boolean) => {
      const update = (e: ChatEvent) => {
        // Past `final` the answer is complete: a failure now loses only the fact suggestions, so it says nothing.
        if (e.type === "error" && tails.current.has(controller)) return;
        setTurns((ts) => ts.map((t) => (t.id === turnId ? applyChatEvent(t, e) : t)));
        // The answer is done at `final`: the composer is free again, though the stream may stay open for `facts`.
        if (e.type === "final" && live.current === controller) {
          live.current = null;
          tails.current.add(controller);
          setBusy(false);
        }
      };
      try {
        const id = typeof chatId === "string" ? chatId : await chatId();
        if (controller.signal.aborted) return;
        const res = await postTurn(id, ask, controller.signal, undefined, { retry });
        await readChatStream(res, update, controller.signal);
      } catch (err) {
        if (!controller.signal.aborted) update({ type: "error", message: err instanceof StartChatError ? err.message : STREAM_ERROR_COPY });
      } finally {
        // Never a question left with no answer and no notice.
        if (controller.signal.aborted) update({ type: "error", message: STOPPED_COPY });
        tails.current.delete(controller);
        if (live.current === controller) {
          live.current = null;
          setBusy(false);
        }
      }
    },
    [chatId],
  );

  const start = useCallback(
    (ask: ChatAsk, replace?: string): boolean => {
      // A turn whose request was stopped no longer holds the chat.
      if (live.current && !live.current.signal.aborted) return false;
      const turnId = localId();
      asks.current.set(turnId, ask);
      const turn = newTurn(turnId, { ...ask, document: ask.document?.name ?? null });
      setTurns((ts) => (replace ? ts.map((t) => (t.id === replace ? turn : t)) : [...ts, turn]));
      const controller = new AbortController();
      live.current = controller;
      setBusy(true);
      void stream(turnId, ask, controller, replace !== undefined);
      return true;
    },
    [stream],
  );

  // The opening question, sent after the mount settles: StrictMode's simulated unmount cancels the timer, never a
  // request in flight, so it is sent once.
  useEffect(() => {
    if (!opening) return;
    const timer = setTimeout(() => {
      asks.current.set(opening.turnId, opening.ask);
      const controller = new AbortController();
      live.current = controller;
      void stream(opening.turnId, opening.ask, controller, false);
    }, 0);
    return () => clearTimeout(timer);
    // Once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = useCallback(async (ask: ChatAsk) => start(ask), [start]);

  /** The question a turn asked: from memory, or (from before a reload) as it was stored, with its document kept by the server. */
  const askOf = useCallback(
    (turnId: string): ChatAsk | null => {
      const turn = turns.find((t) => t.id === turnId);
      const document = turn?.document ? { name: turn.document, kept: true as const } : null;
      return asks.current.get(turnId) ?? (turn ? { text: turn.question, mode: turn.mode, document, matterId: null, ...(turn.focus ? { focus: turn.focus } : {}), ...sentWith(turn) } : null);
    },
    [turns],
  );

  const retry = useCallback(
    (turnId: string, document?: ChatAsk["document"]) => {
      const ask = askOf(turnId);
      if (ask) start(document ? { ...ask, document } : ask, turnId);
    },
    [start, askOf],
  );

  // Sent as a retry, so the server keeps the question once and the new answer replaces the old one in place.
  const swap = useCallback(
    (turnId: string, chatId: string) => {
      const ask = askOf(turnId);
      if (ask) start({ ...ask, recall: [chatId] }, turnId);
    },
    [start, askOf],
  );

  const stop = useCallback(() => {
    live.current?.abort();
  }, []);

  return { turns, busy, send, retry, swap, stop };
}
