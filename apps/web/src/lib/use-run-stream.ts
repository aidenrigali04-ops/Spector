"use client";

import type { RunEvent } from "@spector/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { RunStreamClient, type RunStreamSnapshot } from "./run-stream-client";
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

/** Makes the client that follows one run. Tests pass a fake; the default is `RunStreamClient`. */
export type StreamClientFactory = (
  runId: string,
  from: { events: RunEvent[]; nextSeq: number },
  onChange: (snapshot: RunStreamSnapshot) => void,
) => { start(): void; dispose(): void };

const defaultFactory: StreamClientFactory = (runId, from, onChange) => new RunStreamClient(runId, from, onChange);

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

/**
 * A run's events, live, for React: wraps `RunStreamClient` (reconnects, probes, stall watchdog, dedupe by
 * seq). A new `runId`, or a page refresh, reads from seq 0 and rebuilds the same log; `retry` carries the
 * events held and resumes from the cursor. Unmounting or changing run disposes the client (closes the
 * source and clears its timers).
 */
export function useRunStream(runId: string | null, createClient: StreamClientFactory = defaultFactory): RunStream {
  const [state, setState] = useState<State>(() => initial(runId));
  const [attempt, setAttempt] = useState(0);
  /** What a retry of the same run carries over. */
  const carry = useRef<{ runId: string | null; events: RunEvent[]; nextSeq: number }>({ runId: null, events: [], nextSeq: 0 });

  // A different run: start over (adjusting state while rendering, as React recommends over an effect).
  if (state.runId !== runId) setState(initial(runId));
  const current = state.runId === runId ? state : initial(runId);

  useEffect(() => {
    if (!runId) return;
    const from = carry.current.runId === runId ? carry.current : { events: [], nextSeq: 0 };
    const client = createClient(runId, { events: from.events, nextSeq: from.nextSeq }, (s) => {
      carry.current = { runId, events: s.events, nextSeq: s.nextSeq };
      setState((prev) =>
        prev.runId === runId ? { runId, events: s.events, connection: s.connection, ended: s.ended } : prev,
      );
    });
    client.start();
    return () => client.dispose();
  }, [runId, attempt, createClient]);

  const retry = useCallback(() => {
    setState((s) => ({ ...s, connection: "connecting", ended: null }));
    setAttempt((a) => a + 1);
  }, []);

  return { events: current.events, connection: current.connection, ended: current.ended, retry };
}
