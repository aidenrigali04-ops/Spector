"use client";

import { reduceRun, runSummary, type RunEvent, type RunView } from "@spector/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { useRunStream } from "./use-run-stream";

const SESSION_KEY = "spector:checks";

export interface CheckSession {
  /** The run on screen (its id, name, size, mode, start time and, once done, summary), or null for a new check. */
  run: RecentCheck | null;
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
  /** Back to a new check. A start still in flight is dropped when it answers. Recent checks stay. */
  reset: () => void;
  /** Shows one of this session's checks again (replays its events from the start). */
  open: (runId: string) => void;
  /** This session's checks, newest first. */
  recent: RecentCheck[];
}

/**
 * The run state behind the chat: starts a check, keeps its run id for this tab's session (so a refresh
 * reconnects), streams its events and folds them into a view. Pasted text is kept in memory only, never
 * in storage: a brief may be privileged. After a refresh, a stopped run can't be restarted from its text.
 */
export function useCheckSession(): CheckSession {
  const [stored, setStored] = usePersistentState(SESSION_KEY, "", { session: true });
  const session = useMemo(() => parseSession(stored), [stored]);
  const write = useCallback((next: SessionState) => setStored(next.recent.length ? serializeSession(next) : ""), [setStored]);
  // Writers read the latest state, not the one from their render.
  const latest = useRef<SessionState>(session);
  useEffect(() => {
    latest.current = session;
  }, [session]);

  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState<SessionNotice | null>(null);
  /** The source of each run started in this page's life, for Retry. Memory only. */
  const [sources, setSources] = useState<ReadonlyMap<string, CheckSource>>(() => new Map());
  /** The last start attempt, for retrying a failed start. */
  const attempt = useRef<CheckInput | null>(null);
  /** Bumped by reset, so a start still in flight is dropped when it answers. */
  const generation = useRef(0);
  const busy = useRef(false);

  const run = session.recent.find((r) => r.id === session.current) ?? null;
  const stream = useRunStream(run?.id ?? null);
  const view = useMemo(() => reduceRun(stream.events), [stream.events]);
  const live: LiveState = { connection: stream.connection, ended: stream.ended };
  const phase = run ? runPhase(view, live) : null;
  const incomplete = run !== null && isIncomplete(view, live);
  const problem = run ? runProblem(view, live) : null;
  const over = view.status === "done" || view.status === "failed";
  const summary = run && over ? runSummary(view, checkedAt(stream.events) ?? "") : "";
  const canRestart = run !== null && sources.has(run.id);

  // Keep a finished run's summary in the recent list.
  useEffect(() => {
    if (!run || !summary) return;
    const next = recordSummary(latest.current, run.id, summary);
    if (next !== latest.current) write(next);
  }, [run, summary, write]);

  const start = useCallback(
    async (input: CheckInput): Promise<boolean> => {
      if (busy.current) return false;
      const found = sourceFor(input);
      if ("reason" in found) {
        setNotice({ message: found.reason, retry: false });
        return false;
      }
      const gen = generation.current;
      busy.current = true;
      attempt.current = input;
      setStarting(true);
      setNotice(null);
      const result = await postCheck(found.source, input.mode);
      busy.current = false;
      if (gen !== generation.current) return false;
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
    [write],
  );

  const action = retryAction({ notice, problem, canRestart });

  const retry = useCallback(() => {
    if (action === "start" && attempt.current) void start(attempt.current);
    else if (action === "reconnect") stream.retry();
    else if (action === "restart" && run) {
      const source = sources.get(run.id);
      if (source) void start(source.kind === "file" ? { file: source.file, mode: run.mode } : { text: source.text, name: source.name, mode: run.mode });
    }
  }, [action, start, stream, run, sources]);

  const reset = useCallback(() => {
    generation.current += 1;
    busy.current = false;
    setStarting(false);
    setNotice(null);
    write({ ...latest.current, current: null });
  }, [write]);

  const open = useCallback(
    (runId: string) => {
      if (!latest.current.recent.some((r) => r.id === runId)) return;
      setNotice(null);
      write({ ...latest.current, current: runId });
    },
    [write],
  );

  return {
    run,
    events: stream.events,
    view,
    connection: stream.connection,
    ended: stream.ended,
    live,
    phase,
    incomplete,
    problem,
    summary,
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
