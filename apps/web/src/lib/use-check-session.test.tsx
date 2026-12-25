// @vitest-environment jsdom
import type { RunEvent } from "@spector/core";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { postCheck as realPostCheck, type PostCheckResult, type postCheck, type stopCheck } from "./check-session";
import type { RunStreamSnapshot } from "./run-stream-client";
import { useCheckSession, type CheckSession, type CheckSessionDeps } from "./use-check-session";
import type { CheckRecord } from "./check-record";
import { forgetPersistentStateForTests } from "./use-persistent-state";
import type { StreamClientFactory } from "./use-run-stream";

interface PendingPost {
  text: string | null;
  mode: string;
  signal?: AbortSignal;
  resolve: (r: PostCheckResult) => void;
}
interface FakeClient {
  runId: string;
  onChange: (s: RunStreamSnapshot) => void;
  started: boolean;
  disposed: boolean;
  start(): void;
  dispose(): void;
}

let posts: PendingPost[] = [];
let clients: FakeClient[] = [];

const fakePost: typeof postCheck = (source, mode, opts) =>
  new Promise((resolve) => posts.push({ text: source.kind === "text" ? source.text : null, mode, signal: opts?.signal, resolve }));

const fakeStream: StreamClientFactory = (runId, _from, onChange) => {
  const client: FakeClient = {
    runId,
    onChange,
    started: false,
    disposed: false,
    start() {
      this.started = true;
    },
    dispose() {
      this.disposed = true;
    },
  };
  clients.push(client);
  return client;
};

interface PendingStop {
  runId: string;
  resolve: (r: "stopped" | "finished" | "missing" | "failed") => void;
}
let stops: PendingStop[] = [];
const fakeStop: typeof stopCheck = (runId) => new Promise((resolve) => stops.push({ runId, resolve }));

const DEPS: CheckSessionDeps = { postCheck: fakePost, stopCheck: fakeStop, createStreamClient: fakeStream };

let session: CheckSession;
function Harness({ runId, initial }: { runId?: string | null; initial?: CheckRecord }) {
  const s = useCheckSession(runId === undefined ? DEPS : { ...DEPS, runId, initial });
  useEffect(() => {
    session = s;
  });
  return null;
}

let root: Root | undefined;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  posts = [];
  stops = [];
  clients = [];
  sessionStorage.clear();
  localStorage.clear();
  forgetPersistentStateForTests();
  window.history.replaceState(null, "", "/dashboard");
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<Harness />));
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

const BRIEF = "The grantor remained the owner. Helvering v. Clifford, 309 U.S. 331 (1940).";
const at = "2026-12-06T10:00:00.000Z";

function eventsFor(runId: string, done: boolean): RunEvent[] {
  const base = { runId, at };
  const events: RunEvent[] = [
    { ...base, seq: 0, type: "run_started", task: "cite_check", spectorModel: "x", mode: "quick" },
    { ...base, seq: 1, type: "step_started", step: "find_citations" },
    { ...base, seq: 2, type: "citation_extracted", citationId: "c0", rawText: "309 U.S. 331" },
    { ...base, seq: 3, type: "badge_assigned", citationId: "c0", badge: "verified" },
    { ...base, seq: 4, type: "step_completed", step: "find_citations", durationMs: 5 },
  ] as RunEvent[];
  if (done) events.push({ ...base, seq: 5, type: "run_completed", durationMs: 400 } as RunEvent);
  return events;
}

/** Starts a check and lets its request hang; returns the promise `start` gave back. */
function begin(text = BRIEF, mode: "quick" | "thorough" = "quick") {
  let started!: Promise<boolean>;
  act(() => {
    started = session.start({ text, mode });
  });
  return started;
}

async function answer(i: number, result: PostCheckResult) {
  await act(async () => {
    posts[i]!.resolve(result);
    await Promise.resolve();
  });
}

const emit = (client: FakeClient, snapshot: Partial<RunStreamSnapshot>) =>
  act(() => client.onChange({ events: [], connection: "open", ended: null, nextSeq: 0, ...snapshot }));

const clientFor = (runId: string) => clients.filter((c) => c.runId === runId).at(-1)!;

describe("useCheckSession", () => {
  it("starts a check, follows its events and finishes", async () => {
    const started = begin(BRIEF, "thorough");
    expect(session.starting).toBe(true);
    expect(posts[0]!.mode).toBe("thorough");
    await answer(0, { ok: true, runId: "r1" });
    expect(await started).toBe(true);
    expect(session.starting).toBe(false);
    expect(session.run?.id).toBe("r1");
    expect(session.run?.mode).toBe("thorough");
    expect(session.documentName).toBe("Pasted text");
    expect(session.documentText).toBe(BRIEF);
    // The text is never stored.
    expect(sessionStorage.getItem("spector:checks") ?? "").not.toContain("grantor");

    const client = clientFor("r1");
    expect(client.started).toBe(true);
    emit(client, { events: eventsFor("r1", false), nextSeq: 5 });
    expect(session.phase).toBe("checking");
    expect(session.announcement).toBe("Checking citations");
    expect(session.summary).toBe("");

    emit(client, { events: eventsFor("r1", true), nextSeq: 6, connection: "closed", ended: "finished" });
    expect(session.phase).toBe("done");
    expect(session.announcement).toBe("Check finished");
    expect(session.summary).toMatch(/^1 citation: 1 verified/);
  });

  // Replaces U3's "records the summary once" (A2 N5): the session list is no longer kept in sessionStorage.
  it("writes nothing to spector:checks, and clears an old list once", async () => {
    act(() => root!.unmount());
    sessionStorage.setItem("spector:checks", JSON.stringify({ current: "old", recent: [] }));
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<Harness />));
    expect(sessionStorage.getItem("spector:checks")).toBeNull();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    begin();
    await answer(0, { ok: true, runId: "r1" });
    emit(clientFor("r1"), { events: eventsFor("r1", true), nextSeq: 6, connection: "closed", ended: "finished" });
    expect(setItem.mock.calls.filter(([key]) => key === "spector:checks")).toEqual([]);
    setItem.mockRestore();
  });

  it("drops a start that answers after reset, and aborts its request", async () => {
    const started = begin();
    act(() => session.reset());
    expect(posts[0]!.signal?.aborted).toBe(true);
    expect(session.starting).toBe(false);
    await answer(0, { ok: true, runId: "late" });
    expect(await started).toBe(false);
    expect(session.run).toBeNull();
    expect(clients).toHaveLength(0);
  });

  it("keeps a newer start busy when an older, reset one answers", async () => {
    begin("A");
    act(() => session.reset());
    begin("B");
    expect(posts).toHaveLength(2);
    await answer(0, { ok: true, runId: "rA" });
    // A's late answer must not free the slot B holds: C is refused.
    let c!: Promise<boolean>;
    act(() => {
      c = session.start({ text: "C", mode: "quick" });
    });
    expect(await c).toBe(false);
    expect(posts).toHaveLength(2);
    expect(session.starting).toBe(true);
    await answer(1, { ok: true, runId: "rB" });
    expect(session.run?.id).toBe("rB");
    expect(session.documentText).toBe("B");
  });

  it("disposes the stream when unmounted", async () => {
    begin();
    await answer(0, { ok: true, runId: "r1" });
    const client = clientFor("r1");
    emit(client, { events: eventsFor("r1", false), nextSeq: 5 });
    act(() => root!.unmount());
    root = undefined;
    expect(client.disposed).toBe(true);
  });

  it("retries a start that failed for a retryable reason", async () => {
    begin(BRIEF, "thorough");
    await answer(0, { ok: false, error: { kind: "error", message: "Spector couldn't be reached.", retry: true } });
    expect(session.notice).toEqual({ message: "Spector couldn't be reached.", retry: true });
    expect(session.canRetry).toBe(true);
    act(() => session.retry());
    expect(posts).toHaveLength(2);
    expect(posts[1]!.text).toBe(BRIEF);
    expect(posts[1]!.mode).toBe("thorough");
    await answer(1, { ok: true, runId: "r1" });
    expect(session.run?.id).toBe("r1");
    expect(session.notice).toBeNull();
  });

  it("does not offer Retry when checks are off", async () => {
    begin();
    await answer(0, { ok: false, error: { kind: "disabled" } });
    expect(session.notice?.retry).toBe(false);
    expect(session.canRetry).toBe(false);
  });

  it("a visitor refused with 401 sees the server's sign-in copy, with no Retry", async () => {
    begin();
    const refused = await realPostCheck({ kind: "text", text: BRIEF, name: "Pasted text" }, "quick", {
      fetch: async () => new Response(JSON.stringify({ error: "Sign in to run a check." }), { status: 401 }),
    });
    await answer(0, refused);
    expect(session.notice).toEqual({ message: "Sign in to run a check.", retry: false });
    expect(session.canRetry).toBe(false);
    expect(session.run).toBeNull();
  });

  it("reconnects a dropped connection to the same run", async () => {
    begin();
    await answer(0, { ok: true, runId: "r1" });
    const first = clientFor("r1");
    emit(first, { events: eventsFor("r1", false), nextSeq: 5, connection: "error" });
    expect(session.announcement).toBe("Reconnecting…");
    emit(first, { events: eventsFor("r1", false), nextSeq: 5, connection: "closed", ended: "unreachable" });
    expect(session.problem?.action).toBe("reconnect");
    expect(session.announcement).toBe("The connection to this check was lost.");
    act(() => session.retry());
    expect(first.disposed).toBe(true);
    const second = clientFor("r1");
    expect(second).not.toBe(first);
    expect(posts).toHaveLength(1);
    expect(session.run?.id).toBe("r1");
  });

  it("restarts a run the server can't find, from the text in memory", async () => {
    begin();
    await answer(0, { ok: true, runId: "r1" });
    emit(clientFor("r1"), { connection: "closed", ended: "missing" });
    expect(session.problem?.action).toBe("restart");
    expect(session.canRetry).toBe(true);
    act(() => session.retry());
    expect(posts).toHaveLength(2);
    expect(posts[1]!.text).toBe(BRIEF);
    await answer(1, { ok: true, runId: "r2" });
    expect(session.run?.id).toBe("r2");
  });

  it("puts a started check at its own address, without a remount", async () => {
    const push = vi.spyOn(window.history, "pushState");
    begin();
    await answer(0, { ok: true, runId: "wrun_1" });
    expect(push).toHaveBeenCalledWith(null, "", "/checks/wrun_1");
    expect(window.location.pathname).toBe("/checks/wrun_1");
    // The pasted text stays in memory, so the Document tab still has it after the push.
    expect(session.documentText).toBe(BRIEF);
    expect(session.run?.id).toBe("wrun_1");
    push.mockRestore();
  });

  it("goes back to / on reset", async () => {
    begin();
    await answer(0, { ok: true, runId: "wrun_1" });
    act(() => session.reset());
    expect(window.location.pathname).toBe("/dashboard");
    expect(session.run).toBeNull();
  });

  it("opens the stream for a check given by its address, with nothing in storage", () => {
    act(() => root!.unmount());
    const initial: CheckRecord = {
      id: "wrun_2",
      documentName: "brief.pdf",
      pasted: false,
      mode: "thorough",
      state: "running",
      startedAt: at,
      finishedAt: null,
      counts: null,
      summary: null,
    };
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<Harness runId="wrun_2" initial={initial} />));
    expect(clientFor("wrun_2").started).toBe(true);
    expect(session.run?.name).toBe("brief.pdf");
    expect(session.run?.mode).toBe("thorough");
    // A refresh forgets the text: Retry can't restart it from memory.
    expect(session.documentText).toBeNull();
    emit(clientFor("wrun_2"), { events: eventsFor("wrun_2", true), nextSeq: 6, connection: "closed", ended: "finished" });
    expect(session.phase).toBe("done");
  });
});

describe("stopping a check", () => {
  async function running() {
    begin();
    await answer(0, { ok: true, runId: "r1" });
    emit(clientFor("r1"), { events: eventsFor("r1", false), nextSeq: 5 });
  }
  const settle = (i: number, r: "stopped" | "finished" | "missing" | "failed") =>
    act(async () => {
      stops[i]!.resolve(r);
      await Promise.resolve();
    });

  it("asks the server to stop this run, once, however often it is asked", async () => {
    await running();
    let first!: Promise<void>;
    act(() => {
      first = session.stop();
      void session.stop();
    });
    expect(stops.map((s) => s.runId)).toEqual(["r1"]);
    expect(session.stopping).toBe(true);
    await settle(0, "stopped");
    await first;
    expect(session.notice).toBeNull();
  });

  it("shows the stopped view, announced, once the stream's run_stopped arrives", async () => {
    await running();
    const stoppedEvent = { runId: "r1", at, seq: 5, type: "run_stopped" } as RunEvent;
    emit(clientFor("r1"), { events: [...eventsFor("r1", false), stoppedEvent], nextSeq: 6, connection: "closed", ended: "finished" });
    expect(session.phase).toBe("incomplete");
    expect(session.problem).toMatchObject({ title: "Stopped", action: "restart" });
    expect(session.announcement).toBe("Check stopped");
    expect(session.canRetry).toBe(true);
  });

  it("says it couldn't stop, with Retry that stops again and not a second start", async () => {
    await running();
    act(() => void session.stop());
    await settle(0, "failed");
    expect(session.notice).toEqual({ message: "Spector couldn't stop the check. Please try again.", retry: true, action: "stop" });
    expect(session.canRetry).toBe(true);
    act(() => session.retry());
    expect(stops).toHaveLength(2);
    expect(posts).toHaveLength(1);
    expect(session.notice).toBeNull();
    await settle(1, "stopped");
    expect(session.notice).toBeNull();
  });

  it("says a check that had already finished has finished, with no Retry", async () => {
    await running();
    act(() => void session.stop());
    await settle(0, "finished");
    expect(session.notice).toEqual({ message: "This check has already finished.", retry: false });
    expect(session.canRetry).toBe(false);
    expect(session.stopping).toBe(false);
    // Its own stream then shows how it ended.
    emit(clientFor("r1"), { events: eventsFor("r1", true), nextSeq: 6, connection: "closed", ended: "finished" });
    expect(session.phase).toBe("done");
  });

  it("says a check that isn't found isn't found, with no Retry", async () => {
    await running();
    act(() => void session.stop());
    await settle(0, "missing");
    expect(session.notice).toEqual({ message: "Spector couldn't find this check.", retry: false });
    expect(session.canRetry).toBe(false);
  });

  it("is stopping from the confirm until run_stopped arrives, or the stop fails", async () => {
    await running();
    expect(session.stopping).toBe(false);
    act(() => void session.stop());
    expect(session.stopping).toBe(true);
    await settle(0, "stopped");
    // Answered, but the run is still going: the control stays off.
    expect(session.stopping).toBe(true);
    // And a second ask while it winds down sends nothing.
    act(() => void session.stop());
    expect(stops).toHaveLength(1);
    const stoppedEvent = { runId: "r1", at, seq: 5, type: "run_stopped" } as RunEvent;
    emit(clientFor("r1"), { events: [...eventsFor("r1", false), stoppedEvent], nextSeq: 6, connection: "closed", ended: "finished" });
    expect(session.stopping).toBe(false);
  });

  it("is not stopping after a failed stop, and the check can be stopped again", async () => {
    await running();
    act(() => void session.stop());
    await settle(0, "failed");
    expect(session.stopping).toBe(false);
    act(() => void session.stop());
    expect(stops).toHaveLength(2);
  });
});
