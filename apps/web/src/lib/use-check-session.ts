"use client";

import { reduceRun, runSummary, type RunEvent, type RunView } from "@spector/core";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  addRecent,
  noticeFor,
  parseSession,
  postCheck,
  recordSummary,
  retryAction,
  serializeSession,
  sourceFor,
  type CheckInput,
  type RecentCheck,
  type SessionNotice,
  type SessionState,
} from "./check-session";
import {
  checkedAt,
  isIncomplete,
  retryUnavailableCopy,
  runAnnouncement,
  runPhase,
  runProblem,
  type LiveState,
  type RunPhase,
  type RunProblem,
  type StreamConnection,
  type StreamEnd,
} from "./run-ui";
import { describeSource, type CheckSource } from "./start-check";
import { usePersistentState } from "./use-persistent-state";
import { useRunStream, type StreamClientFactory } from "./use-run-stream";

const SESSION_KEY = "spector:checks";

export interface CheckSession {
  /**
   * False until the stored session has been read (the server render and the hydration pass). Render no
   * first-run or run content until then, so a refresh during a run never flashes the empty screen.
   */
  ready: boolean;
  /** The run on screen (its id, name, size, mode, start time and, once done, summary), or null for a new check. */
  run: RecentCheck | null;
  /** The current document's name ("Pasted text" or the file name); null without a run. */
  documentName: string | null;
  /** The pasted text of the current run, from memory only; null for a file, or after a refresh. */
  documentText: string | null;
  /** The run's events so far, in seq order. Empty without a run. */
  events: RunEvent[];
  /** The events folded into a view (`reduceRun`). */
  view: RunView;
  connection: StreamConnection;
  /** Why the stream closed, once `connection` is "closed". */
  ended: StreamEnd | null;
  live: LiveState;
  /** checking, reconnecting, done or incomplete; null without a run. */
  phase: RunPhase | null;
  /** True when the run is over without finishing: show its results marked "Not finished". */
  incomplete: boolean;
  /** What went wrong with the run, if anything (stopped, lost, missing). */
  problem: RunProblem | null;
  /** The run's one-line summary once it is over; "" while it runs. */
  summary: string;
  /**
   * One line for a polite live region: "Checking citations", "Reconnecting…", "Check finished", or the
   * problem's title when the run stopped or the connection was lost. Phases only, so it doesn't chatter.
   */
  announcement: string;
  /** A start request is in flight. */
  starting: boolean;
  /** Why the last start didn't produce a run (blank input, checks off, server error). */
  notice: SessionNotice | null;
  /** Retry would do something now. */
  canRetry: boolean;
  /** Said instead of Retry when the run must be restarted but its text is no longer in memory. */
  retryUnavailable: string | null;
  /** Starts a check. Resolves true once the run has started. Ignored while another start is in flight. */
  start: (input: CheckInput) => Promise<boolean>;
  /** Starts the failed start again, reopens a lost stream, or restarts a stopped run (see `retryAction`). */
  retry: () => void;
  /** Back to a new check. A start still in flight is aborted and its answer dropped. Recent checks stay. */
  reset: () => void;
  /** Shows one of this session's checks again (replays its events from the start). */
  open: (runId: string) => void;
  /** This session's checks, newest first. */
  recent: RecentCheck[];
}

/** Test seams: a fake start request and a fake stream client. Pass a stable object (module-level). */
export interface CheckSessionDeps {
  postCheck?: typeof postCheck;
  createStreamClient?: StreamClientFactory;
}

const NO_DEPS: CheckSessionDeps = {};
const noop = () => () => {};

/**
 * The run state behind the chat: starts a check, keeps its run id for this tab's session (so a refresh
 * reconnects), streams its events and folds them into a view. Pasted text is kept in memory only, never
 * in storage: a brief may be privileged. After a refresh, a stopped run can't be restarted from its text.
 */
export function useCheckSession(deps: CheckSessionDeps = NO_DEPS): CheckSession {
  const post = deps.postCheck ?? postCheck;
  // False on the server and during hydration, when the stored session hasn't been read yet.
  const ready = useSyncExternalStore(noop, () => true, () => false);
  const [stored, setStored] = usePersistentState(SESSION_KEY, "", { session: true });
  const session = useMemo(() => parseSession(stored), [stored]);
  // Writers read the latest state, not the one from their render.
  const latest = useRef<SessionState>(session);
  useEffect(() => {
    latest.current = session;
  }, [session]);
  const write = useCallback(
    (next: SessionState) => {
      latest.current = next;
      setStored(next.recent.length ? serializeSession(next) : "");
    },
    [setStored],
  );

  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState<SessionNotice | null>(null);
  /** The source of each run started in this page's life, for Retry and the Document tab. Memory only. */
  const [sources, setSources] = useState<ReadonlyMap<string, CheckSource>>(() => new Map());
  /** The last start attempt, for retrying a failed start. */
  const attempt = useRef<CheckInput | null>(null);
  /** Bumped by reset, open and each start, so a start still in flight is dropped when it answers. */
  const generation = useRef(0);
  const busy = useRef(false);
  const inFlight = useRef<AbortController | null>(null);

  const run = session.recent.find((r) => r.id === session.current) ?? null;
  const stream = useRunStream(run?.id ?? null, deps.createStreamClient);
  const view = useMemo(() => reduceRun(stream.events), [stream.events]);
  const live: LiveState = { connection: stream.connection, ended: stream.ended };
  const phase = run ? runPhase(view, live) : null;
  const incomplete = run !== null && isIncomplete(view, live);
  const problem = run ? runProblem(view, live) : null;
  const over = view.status === "done" || view.status === "failed";
  const summary = run && over ? runSummary(view, checkedAt(stream.events) ?? "") : "";
  const canRestart = run !== null && sources.has(run.id);
  const source = run ? sources.get(run.id) : undefined;

  // Keep a finished run's summary in the recent list.
  useEffect(() => {
    if (!run || !summary) return;
    const next = recordSummary(latest.current, run.id, summary);
    if (next !== latest.current) write(next);
  }, [run, summary, write]);

  /** Drops whatever start is in flight: it is aborted, and its answer is ignored. */
  const supersede = useCallback(() => {
    generation.current += 1;
    inFlight.current?.abort();
    inFlight.current = null;
    busy.current = false;
    setStarting(false);
    setNotice(null);
  }, []);

  const start = useCallback(
    async (input: CheckInput): Promise<boolean> => {
      if (busy.current) return false;
      const found = sourceFor(input);
      if ("reason" in found) {
        setNotice({ message: found.reason, retry: false });
        return false;
      }
      inFlight.current?.abort();
      const controller = new AbortController();
      inFlight.current = controller;
      const gen = ++generation.current;
      busy.current = true;
      attempt.current = input;
      setStarting(true);
      setNotice(null);
      const result = await post(found.source, input.mode, { signal: controller.signal });
      // Superseded (reset, open, another start): this answer belongs to nobody, and busy is someone else's.
      if (gen !== generation.current) return false;
      busy.current = false;
      inFlight.current = null;
      setStarting(false);
      if (!result.ok) {
        setNotice(noticeFor(result.error));
        return false;
      }
      setSources((prev) => new Map(prev).set(result.runId, found.source));
      const described = describeSource(found.source);
      write(
        addRecent(latest.current, {
          id: result.runId,
          name: described.name,
          size: described.size,
          pasted: found.source.kind === "text",
          mode: input.mode,
          startedAt: new Date().toISOString(),
        }),
      );
      return true;
    },
    [write, post],
  );

  const action = retryAction({ notice, problem, canRestart });

  const retryStream = stream.retry;
  function retry() {
    if (action === "start" && attempt.current) void start(attempt.current);
    else if (action === "reconnect") retryStream();
    else if (action === "restart" && run && source) {
      void start(source.kind === "file" ? { file: source.file, mode: run.mode } : { text: source.text, name: source.name, mode: run.mode });
    }
  }

  const reset = useCallback(() => {
    supersede();
    write({ ...latest.current, current: null });
  }, [write, supersede]);

  const open = useCallback(
    (runId: string) => {
      if (!latest.current.recent.some((r) => r.id === runId)) return;
      supersede();
      write({ ...latest.current, current: runId });
    },
    [write, supersede],
  );

  return {
    ready,
    run,
    documentName: run?.name ?? null,
    documentText: source?.kind === "text" ? source.text : null,
    events: stream.events,
    view,
    connection: stream.connection,
    ended: stream.ended,
    live,
    phase,
    incomplete,
    problem,
    summary,
    announcement: run ? (problem ? problem.title : runAnnouncement(view, "live", live)) : "",
    starting,
    notice,
    canRetry: action !== null,
    retryUnavailable: run && problem?.action === "restart" && !canRestart ? retryUnavailableCopy(run.pasted) : null,
    start,
    retry,
    reset,
    open,
    recent: session.recent,
  };
}
