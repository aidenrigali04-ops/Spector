import { RunEvent, type RunEventInput } from "@spector/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FLUSH_MS,
  MAX_RECONNECTS,
  RunStreamClient,
  WATCHDOG_MS,
  type EventSourceLike,
  type RunStreamSnapshot,
} from "./run-stream-client";

const ev = (seq: number, input: RunEventInput = { type: "step_started", step: "look_up" }): RunEvent =>
  RunEvent.parse({ ...input, runId: "r1", seq, at: new Date(seq * 1000).toISOString() });
const DONE = (seq: number) => ev(seq, { type: "run_completed", durationMs: 5 });

/** A stand-in EventSource: the test drives it. */
class FakeSource implements EventSourceLike {
  static instances: FakeSource[] = [];
  readyState = 0;
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  listeners = new Map<string, () => void>();
  constructor(public url: string) {
    FakeSource.instances.push(this);
  }
  addEventListener(type: string, fn: () => void) {
    this.listeners.set(type, fn);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  send(...events: RunEvent[]) {
    for (const e of events) this.onmessage?.({ data: JSON.stringify(e) });
  }
  ping() {
    this.listeners.get("ping")?.();
  }
  /** The browser is retrying on its own. */
  drop() {
    this.readyState = 0;
    this.onerror?.();
  }
  /** The browser has given up (the server closed, or answered 204 or an error). */
  fail() {
    this.readyState = 2;
    this.onerror?.();
  }
}

const last = () => FakeSource.instances.at(-1)!;
const seqs = (s: RunStreamSnapshot) => s.events.map((e) => e.seq);

function setup(statuses: number[] = []) {
  const snapshots: RunStreamSnapshot[] = [];
  const fetch = vi.fn(async () => ({ status: statuses.shift() ?? 503, body: null }));
  const client = new RunStreamClient("r1", { events: [], nextSeq: 0 }, (s) => snapshots.push(s), {
    EventSource: FakeSource,
    fetch,
  });
  client.start();
  const now = () => snapshots.at(-1)!;
  return { client, fetch, snapshots, now };
}

/** Lets the probe's fetch promise settle. */
const settle = async () => {
  await vi.advanceTimersByTimeAsync(0);
};

beforeEach(() => {
  vi.useFakeTimers();
  FakeSource.instances = [];
});
afterEach(() => {
  vi.useRealTimers();
});

describe("RunStreamClient", () => {
  it("opens the run's stream from seq 0", () => {
    setup();
    expect(last().url).toBe("/api/checks/r1/stream");
  });

  it("a terminal event closes the source and ends 'finished'", () => {
    const { now } = setup();
    last().open();
    last().send(ev(0), ev(1), DONE(2));
    expect(last().closed).toBe(true);
    expect(now()).toMatchObject({ connection: "closed", ended: "finished" });
    expect(seqs(now())).toEqual([0, 1, 2]);
  });

  it("run_stopped is a terminal event: it closes the source and ends 'finished'", () => {
    const { now } = setup();
    last().open();
    last().send(ev(0), ev(1), ev(2, { type: "run_stopped" }));
    expect(last().closed).toBe(true);
    expect(now()).toMatchObject({ connection: "closed", ended: "finished", nextSeq: 3 });
    expect(seqs(now())).toEqual([0, 1, 2]);
    // Nothing more is asked for after it.
    expect(FakeSource.instances).toHaveLength(1);
  });

  it("batches events into one update per flush", async () => {
    const { snapshots, now } = setup();
    last().open();
    const before = snapshots.length;
    last().send(ev(0), ev(1), ev(2), ev(3));
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    expect(snapshots.length).toBe(before + 1);
    expect(seqs(now())).toEqual([0, 1, 2, 3]);
  });

  it("while the browser reconnects on its own: 'error', events kept", async () => {
    const { now } = setup();
    last().open();
    last().send(ev(0));
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    last().drop();
    expect(now().connection).toBe("error");
    expect(seqs(now())).toEqual([0]);
  });

  it("a 204 probe after the browser gives up: 'ended'", async () => {
    const { now, fetch } = setup([204]);
    last().open();
    last().send(ev(0), ev(1));
    last().fail();
    await settle();
    expect(fetch).toHaveBeenCalledWith("/api/checks/r1/stream?from=2", expect.anything());
    expect(now()).toMatchObject({ connection: "closed", ended: "ended" });
    expect(seqs(now())).toEqual([0, 1]);
  });

  it("a 404 probe: 'missing'", async () => {
    const { now } = setup([404]);
    last().fail();
    await settle();
    expect(now()).toMatchObject({ connection: "closed", ended: "missing" });
  });

  it("a 503 backs off and reopens from the cursor, then gives up as 'unreachable'", async () => {
    const { now, fetch } = setup([]);
    last().open();
    last().send(ev(0), ev(1), ev(2));
    for (let attempt = 1; attempt <= MAX_RECONNECTS; attempt++) {
      const before = FakeSource.instances.length;
      last().fail();
      await settle();
      expect(now()).toMatchObject({ connection: "error", ended: null });
      await vi.advanceTimersByTimeAsync(Math.min(30_000, 1000 * 2 ** attempt) - 1);
      expect(FakeSource.instances.length).toBe(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(FakeSource.instances.length).toBe(before + 1);
      expect(last().url).toBe("/api/checks/r1/stream?from=3");
    }
    last().fail();
    await settle();
    expect(fetch).toHaveBeenCalledTimes(MAX_RECONNECTS + 1);
    expect(now()).toMatchObject({ connection: "closed", ended: "unreachable" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an open resets the backoff", async () => {
    const { now } = setup([]);
    last().fail();
    await settle();
    await vi.advanceTimersByTimeAsync(2000);
    last().open();
    expect(now().connection).toBe("open");
    last().fail();
    await settle();
    await vi.advanceTimersByTimeAsync(2000); // the first delay again, not the second
    expect(FakeSource.instances).toHaveLength(3);
  });

  it("replayed seqs are never duplicated, after a reconnect from an older point", async () => {
    const { now } = setup([503]);
    last().open();
    last().send(ev(0), ev(1), ev(2), ev(3));
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    last().fail();
    await settle();
    await vi.advanceTimersByTimeAsync(2000);
    last().open();
    last().send(ev(2), ev(3), ev(4), DONE(5));
    expect(seqs(now())).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("tolerates a gap in seqs and never waits for the missing one", () => {
    const { now } = setup();
    last().open();
    last().send(ev(0), ev(1), ev(3), DONE(4));
    expect(seqs(now())).toEqual([0, 1, 3, 4]);
    expect(now().ended).toBe("finished");
  });

  it("drops messages that aren't run events", async () => {
    const { now } = setup();
    last().open();
    last().onmessage?.({ data: "not json" });
    last().onmessage?.({ data: JSON.stringify({ seq: 1 }) });
    last().send(ev(0));
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    expect(seqs(now())).toEqual([0]);
  });

  it("starts from a carried cursor and keeps the events it was given (retry)", () => {
    const snapshots: RunStreamSnapshot[] = [];
    const client = new RunStreamClient("r1", { events: [ev(0), ev(1)], nextSeq: 2 }, (s) => snapshots.push(s), {
      EventSource: FakeSource,
      fetch: vi.fn(),
    });
    client.start();
    expect(last().url).toBe("/api/checks/r1/stream?from=2");
    last().send(ev(1), DONE(2));
    expect(seqs(snapshots.at(-1)!)).toEqual([0, 1, 2]);
  });

  describe("stall watchdog", () => {
    it("nothing at all for 45 s while running: 'Reconnecting…', close, reopen from the cursor", async () => {
      const { now } = setup();
      last().open();
      last().send(ev(0), ev(1));
      await vi.advanceTimersByTimeAsync(WATCHDOG_MS - 1);
      expect(now().connection).toBe("open");
      const stalled = last();
      await vi.advanceTimersByTimeAsync(1);
      expect(stalled.closed).toBe(true);
      expect(now().connection).toBe("error");
      await vi.advanceTimersByTimeAsync(2000);
      expect(last()).not.toBe(stalled);
      expect(last().url).toBe("/api/checks/r1/stream?from=2");
    });

    it("pings keep a quiet run alive", async () => {
      const { now } = setup();
      last().open();
      for (let i = 0; i < 6; i++) {
        await vi.advanceTimersByTimeAsync(15_000);
        last().ping();
      }
      expect(now().connection).toBe("open");
      expect(FakeSource.instances).toHaveLength(1);
    });

    it("a source that never opens is also caught", async () => {
      const { now } = setup();
      await vi.advanceTimersByTimeAsync(WATCHDOG_MS);
      expect(now().connection).toBe("error");
    });

    it("stops once the run has finished", async () => {
      setup();
      last().open();
      last().send(DONE(0));
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe("dispose (unmount, or a different run)", () => {
    it("closes the source and clears every timer", async () => {
      const { client } = setup();
      last().open();
      last().send(ev(0));
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      client.dispose();
      expect(last().closed).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("cancels a pending reconnect and ignores a probe that answers later", async () => {
      let answer!: (r: { status: number; body: null }) => void;
      const snapshots: RunStreamSnapshot[] = [];
      const client = new RunStreamClient("r1", { events: [], nextSeq: 0 }, (s) => snapshots.push(s), {
        EventSource: FakeSource,
        fetch: () => new Promise((resolve) => (answer = resolve)),
      });
      client.start();
      last().fail();
      const count = snapshots.length;
      client.dispose();
      answer({ status: 204, body: null });
      await settle();
      expect(snapshots.length).toBe(count);
      expect(vi.getTimerCount()).toBe(0);
      expect(FakeSource.instances).toHaveLength(1);
    });

    it("events still buffered are not reported after dispose", async () => {
      const { client, snapshots } = setup();
      last().open();
      const count = snapshots.length;
      last().send(ev(0));
      client.dispose();
      await vi.advanceTimersByTimeAsync(FLUSH_MS * 2);
      expect(snapshots.length).toBe(count);
    });
  });
});
