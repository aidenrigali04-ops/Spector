// @vitest-environment jsdom
import type { RunEvent } from "@spector/core";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PostCheckResult, postCheck } from "./check-session";
import type { RunStreamSnapshot } from "./run-stream-client";
import { useCheckSession, type CheckSession, type CheckSessionDeps } from "./use-check-session";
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

const DEPS: CheckSessionDeps = { postCheck: fakePost, createStreamClient: fakeStream };

let session: CheckSession;
function Harness() {
  const s = useCheckSession(DEPS);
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
  clients = [];
  sessionStorage.clear();
  localStorage.clear();
  forgetPersistentStateForTests();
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
    expect(session.recent.map((r) => r.id)).toEqual(["r1"]);
    // The text is never stored.
    expect(sessionStorage.getItem("spector:checks")).not.toContain("grantor");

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
    expect(session.recent[0]!.summary).toBe(session.summary);
  });

  it("records the summary once", async () => {
    begin();
    await answer(0, { ok: true, runId: "r1" });
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const client = clientFor("r1");
    emit(client, { events: eventsFor("r1", true), nextSeq: 6, connection: "closed", ended: "finished" });
    emit(client, { events: eventsFor("r1", true), nextSeq: 6, connection: "closed", ended: "finished" });
    const writes = setItem.mock.calls.filter(([key, value]) => key === "spector:checks" && value.includes("1 verified"));
    expect(writes).toHaveLength(1);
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
    expect(session.recent).toEqual([]);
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
    expect(session.recent.map((r) => r.id)).toEqual(["r2", "r1"]);
  });

  it("opens a recent check again, and drops a start in flight", async () => {
    begin("first");
    await answer(0, { ok: true, runId: "r1" });
    begin("second");
    await answer(1, { ok: true, runId: "r2" });
    expect(session.run?.id).toBe("r2");

    begin("third");
    act(() => session.open("r1"));
    expect(posts[2]!.signal?.aborted).toBe(true);
    expect(session.starting).toBe(false);
    expect(session.run?.id).toBe("r1");
    expect(session.documentText).toBe("first");
    expect(clientFor("r1").started).toBe(true);
    await answer(2, { ok: true, runId: "r3" });
    expect(session.run?.id).toBe("r1");
    expect(session.recent.map((r) => r.id)).toEqual(["r2", "r1"]);
  });

  it("ignores an id that isn't in this session", async () => {
    act(() => session.open("nope"));
    expect(session.run).toBeNull();
  });
});
