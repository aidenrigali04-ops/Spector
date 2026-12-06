"use client";

import { RunEvent } from "@spector/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { mergeEvents } from "./merge-events";
import type { StreamConnection, StreamEnd } from "./run-ui";

export interface RunStream {
  /** The run's events so far, one per seq, in seq order. */
  events: RunEvent[];
  connection: StreamConnection;
  /** Why the stream closed, once `connection` is "closed". */
  ended: StreamEnd | null;
  /** Opens the stream again from the last event held (after it closed or gave up reconnecting). */
  retry: () => void;
}

interface State {
  runId: string | null;
  events: RunEvent[];
  connection: StreamConnection;
  ended: StreamEnd | null;
}

const initial = (runId: string | null): State => ({
  runId,
  events: [],
  connection: runId ? "connecting" : "closed",
  ended: null,
});

/** Reconnect attempts of our own (after the browser's EventSource gives up) before saying the connection is lost. */
const MAX_RECONNECTS = 5;
/** Events are applied at most this often, so a batch of four citations is one render, not thirty. */
const FLUSH_MS = 50;

const isTerminal = (e: RunEvent) => e.type === "run_completed" || e.type === "run_failed";

/**
 * Follows a run's events over Server-Sent Events (`GET /api/checks/<runId>/stream`).
 *
 * - The browser reconnects a dropped stream on its own, resuming with `Last-Event-ID`; meanwhile
 *   `connection` is "error" and the events held so far stay.
 * - When the browser stops (the server closed the stream, or answered 204 or an error), the stream route is
 *   asked once more to learn why: 204, the run ended and has nothing more; 404, the run isn't there; anything
 *   else is retried with backoff, then reported as "unreachable".
 * - A new `runId` (or a page refresh) reads from seq 0; `mergeEvents` drops anything already held, so the
 *   same log is rebuilt without duplicates. Gaps in seq are never waited on.
 */
export function useRunStream(runId: string | null): RunStream {
  const [state, setState] = useState<State>(() => initial(runId));
  const [attempt, setAttempt] = useState(0);
  /** The next seq to ask for, per run. */
  const cursor = useRef<{ runId: string | null; next: number }>({ runId: null, next: 0 });

  // A different run: start over (adjusting state while rendering, as React recommends over an effect).
  if (state.runId !== runId) setState(initial(runId));
  const current = state.runId === runId ? state : initial(runId);

  useEffect(() => {
    if (!runId) return;
    let disposed = false;
    let finished = false;
    let failures = 0;
    let source: EventSource | null = null;
    let reconnectTimer: number | undefined;
    let flushTimer: number | undefined;
    const buffer: RunEvent[] = [];
    const probes = new AbortController();

    const update = (patch: Partial<State>) => setState((s) => (s.runId === runId ? { ...s, ...patch } : s));

    const url = () => {
      const from = cursor.current.runId === runId ? cursor.current.next : 0;
      return `/api/checks/${encodeURIComponent(runId)}/stream${from > 0 ? `?from=${from}` : ""}`;
    };

    const flush = () => {
      window.clearTimeout(flushTimer);
      flushTimer = undefined;
      if (buffer.length === 0) return;
      const batch = buffer.splice(0);
      const next = Math.max(...batch.map((e) => e.seq)) + 1;
      if (cursor.current.runId !== runId || cursor.current.next < next) cursor.current = { runId, next };
      setState((s) => (s.runId === runId ? { ...s, events: mergeEvents(s.events, batch) } : s));
    };

    const probe = async () => {
      let status: number | null = null;
      try {
        const res = await fetch(url(), { headers: { accept: "text/event-stream" }, cache: "no-store", signal: probes.signal });
        status = res.status;
        res.body?.cancel().catch(() => undefined);
      } catch {
        // No answer: retried below.
      }
      if (disposed) return;
      if (status === 204) return update({ connection: "closed", ended: "ended" });
      if (status === 404) return update({ connection: "closed", ended: "missing" });
      failures += 1;
      if (failures > MAX_RECONNECTS) return update({ connection: "closed", ended: "unreachable" });
      update({ connection: "error", ended: null });
      reconnectTimer = window.setTimeout(open, Math.min(30_000, 1000 * 2 ** failures));
    };

    function open() {
      if (disposed) return;
      const es = new EventSource(url());
      source = es;
      es.onopen = () => {
        failures = 0;
        update({ connection: "open", ended: null });
      };
      es.onmessage = (message: MessageEvent<string>) => {
        let parsed;
        try {
          parsed = RunEvent.safeParse(JSON.parse(message.data));
        } catch {
          return;
        }
        if (!parsed.success) return;
        buffer.push(parsed.data);
        if (isTerminal(parsed.data)) {
          finished = true;
          es.close();
          flush();
          update({ connection: "closed", ended: "finished" });
          return;
        }
        flushTimer ??= window.setTimeout(flush, FLUSH_MS);
      };
      es.onerror = () => {
        if (disposed || finished) return;
        if (es.readyState === EventSource.CONNECTING) {
          update({ connection: "error" });
          return;
        }
        es.close();
        flush();
        void probe();
      };
    }

    open();
    return () => {
      disposed = true;
      source?.close();
      probes.abort();
      window.clearTimeout(reconnectTimer);
      window.clearTimeout(flushTimer);
    };
  }, [runId, attempt]);

  const retry = useCallback(() => {
    setState((s) => ({ ...s, connection: "connecting", ended: null }));
    setAttempt((a) => a + 1);
  }, []);

  return { events: current.events, connection: current.connection, ended: current.ended, retry };
}
