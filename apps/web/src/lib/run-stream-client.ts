import { RunEvent } from "@spector/core";
import { mergeEvents } from "./merge-events";
import type { StreamConnection, StreamEnd } from "./run-ui";

/**
 * Follows one run's events over Server-Sent Events (`GET /api/checks/<runId>/stream`). Plain TypeScript,
 * so it can be tested with a fake EventSource, fetch and timers; `useRunStream` wraps it for React.
 *
 * - The browser reconnects a dropped stream on its own, resuming with `Last-Event-ID`; meanwhile
 *   `connection` is "error" and the events held so far stay.
 * - When the browser stops (the server closed the stream, or answered 204 or an error), the stream route is
 *   asked once more to learn why: 204, the run ended and has nothing more ("ended"); 404, the run isn't
 *   there ("missing"); anything else is retried with backoff, then reported as "unreachable".
 * - Stall watchdog: the server sends a named `ping` event every 15 s while a run is quiet. Nothing at all
 *   (no event, no ping, no open) for 45 s means the connection has stalled silently: the source is closed
 *   and reopened from the cursor, and meanwhile `connection` is "error".
 * - Seqs: events are merged by seq (`mergeEvents`), so a replay after a reconnect or refresh never
 *   duplicates a row, and a gap is never waited on.
 */

export interface EventSourceLike {
  readyState: number;
  onopen: (() => void) | null;
  onmessage: ((m: { data: string }) => void) | null;
  onerror: (() => void) | null;
  addEventListener(type: "ping", listener: () => void): void;
  close(): void;
}

export interface RunStreamDeps {
  EventSource: new (url: string) => EventSourceLike;
  fetch: (url: string, init: RequestInit) => Promise<{ status: number; body?: { cancel(): Promise<void> } | null }>;
}

export interface RunStreamSnapshot {
  events: RunEvent[];
  connection: StreamConnection;
  ended: StreamEnd | null;
  /** The next seq to ask for. */
  nextSeq: number;
}

/** Reconnect attempts of our own (after the browser's EventSource gives up) before saying the connection is lost. */
export const MAX_RECONNECTS = 5;
/** Events are applied at most this often, so a batch of four citations is one update, not thirty. */
export const FLUSH_MS = 50;
/** Three missed pings: the connection has stalled. */
export const WATCHDOG_MS = 45_000;

const CONNECTING = 0;
const backoff = (failures: number) => Math.min(30_000, 1000 * 2 ** failures);
const isTerminal = (e: RunEvent) => e.type === "run_completed" || e.type === "run_failed";

const browserDeps = (): RunStreamDeps => ({
  EventSource: window.EventSource as unknown as RunStreamDeps["EventSource"],
  fetch: (url, init) => window.fetch(url, init),
});

export class RunStreamClient {
  private state: RunStreamSnapshot;
  private source: EventSourceLike | null = null;
  private disposed = false;
  private finished = false;
  private failures = 0;
  private buffer: RunEvent[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private watchdog: ReturnType<typeof setTimeout> | undefined;
  private readonly probes = new AbortController();
  private readonly deps: RunStreamDeps;

  constructor(
    private readonly runId: string,
    initial: { events: RunEvent[]; nextSeq: number },
    private readonly onChange: (snapshot: RunStreamSnapshot) => void,
    deps?: RunStreamDeps,
  ) {
    this.deps = deps ?? browserDeps();
    this.state = { events: initial.events, nextSeq: initial.nextSeq, connection: "connecting", ended: null };
  }

  start(): void {
    this.open();
  }

  /** Closes the source and clears every timer; nothing is reported afterwards. */
  dispose(): void {
    this.disposed = true;
    this.source?.close();
    this.probes.abort();
    clearTimeout(this.flushTimer);
    clearTimeout(this.reconnectTimer);
    clearTimeout(this.watchdog);
    this.flushTimer = this.reconnectTimer = this.watchdog = undefined;
  }

  private set(patch: Partial<RunStreamSnapshot>) {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    this.onChange(this.state);
  }

  private url() {
    const from = this.state.nextSeq;
    return `/api/checks/${encodeURIComponent(this.runId)}/stream${from > 0 ? `?from=${from}` : ""}`;
  }

  private flush() {
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    if (this.buffer.length === 0 || this.disposed) return;
    const batch = this.buffer.splice(0);
    const next = Math.max(this.state.nextSeq, ...batch.map((e) => e.seq + 1));
    const events = mergeEvents(this.state.events, batch);
    if (events !== this.state.events || next !== this.state.nextSeq) this.set({ events, nextSeq: next });
  }

  /** (Re)starts the stall watchdog. Anything from the server counts as a sign of life. */
  private arm() {
    clearTimeout(this.watchdog);
    this.watchdog = undefined;
    if (this.finished || this.disposed) return;
    this.watchdog = setTimeout(() => this.stalled(), WATCHDOG_MS);
  }

  private stalled() {
    this.watchdog = undefined;
    this.source?.close();
    this.flush();
    this.retryLater();
  }

  private retryLater() {
    this.failures += 1;
    if (this.failures > MAX_RECONNECTS) {
      clearTimeout(this.watchdog);
      this.watchdog = undefined;
      this.set({ connection: "closed", ended: "unreachable" });
      return;
    }
    this.set({ connection: "error", ended: null });
    this.reconnectTimer = setTimeout(() => this.open(), backoff(this.failures));
  }

  private end(ended: StreamEnd) {
    clearTimeout(this.watchdog);
    this.watchdog = undefined;
    this.set({ connection: "closed", ended });
  }

  private async probe() {
    let status: number | null = null;
    try {
      const res = await this.deps.fetch(this.url(), {
        headers: { accept: "text/event-stream" },
        cache: "no-store",
        signal: this.probes.signal,
      });
      status = res.status;
      res.body?.cancel().catch(() => undefined);
    } catch {
      // No answer: retried below.
    }
    if (this.disposed) return;
    if (status === 204) return this.end("ended");
    if (status === 404) return this.end("missing");
    this.retryLater();
  }

  private open() {
    this.reconnectTimer = undefined;
    if (this.disposed) return;
    const es = new this.deps.EventSource(this.url());
    this.source = es;
    this.arm();
    es.onopen = () => {
      this.failures = 0;
      this.arm();
      this.set({ connection: "open", ended: null });
    };
    es.addEventListener("ping", () => this.arm());
    es.onmessage = (message: { data: string }) => {
      this.arm();
      let parsed;
      try {
        parsed = RunEvent.safeParse(JSON.parse(message.data));
      } catch {
        return;
      }
      if (!parsed.success) return;
      this.buffer.push(parsed.data);
      if (isTerminal(parsed.data)) {
        this.finished = true;
        es.close();
        this.flush();
        this.end("finished");
        return;
      }
      this.flushTimer ??= setTimeout(() => this.flush(), FLUSH_MS);
    };
    es.onerror = () => {
      if (this.disposed || this.finished || es !== this.source) return;
      if (es.readyState === CONNECTING) {
        this.set({ connection: "error" });
        return;
      }
      es.close();
      this.flush();
      void this.probe();
    };
  }
}
