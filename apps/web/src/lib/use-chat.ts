"use client";

import type { ChatEvent } from "@spector/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { readChatStream, STREAM_ERROR_COPY } from "./chat-stream-client";
import { applyChatEvent, newTurn, type Turn } from "./chat-turns";
import type { ChatAsk } from "./composer-state";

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
  if (doc && "file" in doc) {
    const form = new FormData();
    form.set("text", ask.text);
    form.set("mode", ask.mode);
    if (retry) form.set("retry", "true");
    form.set("file", doc.file, doc.name);
    return fetchImpl(url, { method: "POST", body: form, signal });
  }
  // A kept document (the chat's stored one, after a reload) goes as a flag: the server attaches it by its file.
  const document = doc && "kept" in doc ? { keepDocument: true } : doc ? { document: { name: doc.name, text: doc.text } } : {};
  const body = { text: ask.text, mode: ask.mode, ...document, ...(retry ? { retry: true } : {}) };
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

/** `POST /api/chats`: a new chat's id, or the reason it couldn't start. */
export async function startChat(matterId: string | null, fetchImpl: FetchLike = (u, i) => fetch(u, i)): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  try {
    const res = await fetchImpl("/api/chats", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(matterId ? { matterId } : {}),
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
  /** Asks a failed turn's question again, in its place. */
  retry: (turnId: string) => void;
}

let nextLocal = 0;

export function useChat(chatId: string, initial: Turn[]): UseChat {
  const [turns, setTurns] = useState<Turn[]>(initial);
  const [busy, setBusy] = useState(false);
  const live = useRef<AbortController | null>(null);
  /** Streams past their answer's `final`, still open only to deliver the `facts` proposals. They no longer hold the chat. */
  const tails = useRef(new Set<AbortController>());
  const asks = useRef(new Map<string, ChatAsk>());

  const mounted = useRef(false);

  // Leaving the page (or the chat) stops the answer: the server stops its checks too. Under StrictMode the
  // cleanup also runs on the simulated remount; a turn stopped that way while the page stays gets a notice.
  useEffect(() => {
    mounted.current = true;
    const open = tails.current;
    return () => {
      mounted.current = false;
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
        const res = await postTurn(chatId, ask, controller.signal, undefined, { retry });
        await readChatStream(res, update, controller.signal);
      } catch {
        if (!controller.signal.aborted) update({ type: "error", message: STREAM_ERROR_COPY });
      } finally {
        // Never a question left with no answer and no notice while the page is open.
        if (controller.signal.aborted && mounted.current) update({ type: "error", message: STOPPED_COPY });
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
      const turnId = `turn-${++nextLocal}`;
      asks.current.set(turnId, ask);
      const turn = newTurn(turnId, { text: ask.text, mode: ask.mode, document: ask.document?.name ?? null });
      setTurns((ts) => (replace ? ts.map((t) => (t.id === replace ? turn : t)) : [...ts, turn]));
      const controller = new AbortController();
      live.current = controller;
      setBusy(true);
      void stream(turnId, ask, controller, replace !== undefined);
      return true;
    },
    [stream],
  );

  const send = useCallback(async (ask: ChatAsk) => start(ask), [start]);

  const retry = useCallback(
    (turnId: string) => {
      // A turn from before a reload has no document left in memory: its question is asked again alone.
      const turn = turns.find((t) => t.id === turnId);
      const ask = asks.current.get(turnId) ?? (turn ? { text: turn.question, mode: turn.mode, document: null, matterId: null } : null);
      if (ask) start(ask, turnId);
    },
    [start, turns],
  );

  return { turns, busy, send, retry };
}
