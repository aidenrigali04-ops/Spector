"use client";

import { DEFAULT_RUN_MODE, reduceRun, runSummary, type RunEvent, type RunView } from "@spector/core";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CheckRecord } from "./check-record";
import {
  addRecent,
  EMPTY_SESSION,
  noticeFor,
  postCheck,
  retryAction,
  sourceFor,
  stopCheck,
  stopNotice,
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
import { recallSource, rememberSource } from "./session-sources";
import { describeSource } from "./start-check";
import { HOME_PATH } from "./site-routing";
import { useRunStream, type StreamClientFactory } from "./use-run-stream";

/** The sessionStorage list earlier versions kept; cleared once on load. */
const OLD_SESSION_KEY = "spector:checks";

/** The address of one check. */
export const checkPath = (runId: string) => `/checks/${runId}`;

/** The run id in a `/checks/<id>` pathname; null for `/dashboard`; undefined for any other page. */
function runIdFromPath(pathname: string | null): string | null | undefined {
  if (pathname === null) return undefined;
  if (pathname === HOME_PATH) return null;
  const match = /^\/checks\/([^/]+)\/?$/.exec(pathname);
  return match ? decodeURIComponent(match[1]!) : undefined;
}

/** What a stored check gives the screen before its events arrive. Its size isn't kept, so it is blank. */
function fromRecord(record: CheckRecord): RecentCheck {
  return {
    id: record.id,
    name: record.documentName,
    size: "",
    pasted: record.pasted,
    mode: record.mode,
    startedAt: record.startedAt,
  };
}

export interface CheckSession {
  /**
   * False during the server render and the hydration pass. Render no first-run or run content until then,
   * so the first paint never flashes the empty screen.
   */
  ready: boolean;
  /** The run on screen (its id, name, size, mode and start time), or null for a new check. */
  run: RecentCheck | null;
  /** The run on screen was started in this tab, so the viewer ran it. */
  startedHere: boolean;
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
  /** Starts the failed start again, stops again after a failed stop, reopens a lost stream, or restarts a stopped run (see `retryAction`). */
  retry: () => void;
  /**
   * A stop was asked for and the check is still going: from the confirm until `run_stopped` arrives (or the
   * stop fails). The stop control reads "Stopping…" and is off meanwhile.
   */
  stopping: boolean;
  /**
   * Asks the server to stop the run on screen. The stream then ends with `run_stopped`, which is what turns
   * the view to Stopped. Ignored while a stop is in flight; a failure sets a notice with Retry.
   */
  stop: () => Promise<void>;
  /** Back to a new check at `/dashboard`. A start still in flight is aborted and its answer dropped. */
  reset: () => void;
}

/** Test seams: a fake start request and a fake stream client. Pass a stable object (module-level). */
export interface CheckSessionDeps {
  postCheck?: typeof postCheck;
  stopCheck?: typeof stopCheck;
  createStreamClient?: StreamClientFactory;
}

export interface CheckSessionOptions extends CheckSessionDeps {
  /** The check at this page's address (`/checks/<id>`), or null on `/dashboard`. */
  runId?: string | null;
  /** Its stored record, from the server page. */
  initial?: CheckRecord;
}

const NO_OPTIONS: CheckSessionOptions = {};
const noop = () => () => {};

/**
 * The run state behind the chat: starts a check, moves it to its own address (`/checks/<id>`, so a
 * refresh reconnects from the address alone), streams its events and folds them into a view. Pasted text
 * is kept in memory only, never in storage: a brief may be privileged. After a refresh, a stopped run
 * can't be restarted from its text.
 */
export function useCheckSession(options: CheckSessionOptions = NO_OPTIONS): CheckSession {
  const { runId = null, initial } = options;
  const post = options.postCheck ?? postCheck;
  const postStop = options.stopCheck ?? stopCheck;
  const deps = options;
  // False on the server and during hydration.
  const ready = useSyncExternalStore(noop, () => true, () => false);

  // The checks started on this page, and which run is on screen: `runId` at first, then a start's run.
  const [session, setSession] = useState<SessionState>(() => ({ ...EMPTY_SESSION, current: runId }));
  // Writers read the latest state, not the one from their render.
  const latest = useRef<SessionState>(session);
  const write = useCallback((next: SessionState) => {
    latest.current = next;
    setSession(next);
  }, []);

  // A start moves the address with pushState (no remount); Next keeps `usePathname` in step. When the
  // address changes some other way (Back, Forward), the run on screen follows it.
  const pathname = usePathname();
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    const fromPath = runIdFromPath(pathname);
    if (fromPath !== undefined && fromPath !== session.current) setSession({ ...session, current: fromPath });
  }
  useEffect(() => {
    latest.current = session;
  }, [session]);

  // The list earlier versions kept in sessionStorage is no longer used.
  useEffect(() => {
    try {
      sessionStorage.removeItem(OLD_SESSION_KEY);
    } catch {
      // Storage blocked: nothing to clear.
    }
  }, []);

  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState<SessionNotice | null>(null);
  /** The last start attempt, for retrying a failed start. */
  const attempt = useRef<CheckInput | null>(null);
  /** Bumped by reset and by each start, so a start still in flight is dropped when it answers. */
  const generation = useRef(0);
  const busy = useRef(false);
  const inFlight = useRef<AbortController | null>(null);

  const shownId = session.current;
  const startedHere = session.recent;
  const run = useMemo((): RecentCheck | null => {
    if (shownId === null) return null;
    const started = startedHere.find((r) => r.id === shownId);
    if (started) return started;
    if (initial?.id === shownId) return fromRecord(initial);
    // Reached by Back or Forward with nothing known about it: its events still say what it is.
    return { id: shownId, name: "Check", size: "", pasted: false, mode: DEFAULT_RUN_MODE, startedAt: "" };
  }, [shownId, startedHere, initial]);
  const stream = useRunStream(run?.id ?? null, deps.createStreamClient);
  const view = useMemo(() => reduceRun(stream.events), [stream.events]);
  const live: LiveState = { connection: stream.connection, ended: stream.ended };
  const phase = run ? runPhase(view, live) : null;
  const incomplete = run !== null && isIncomplete(view, live);
  const problem = run ? runProblem(view, live) : null;
  const over = view.status === "done" || view.status === "failed" || view.status === "stopped";
  const summary = run && over ? runSummary(view, checkedAt(stream.events) ?? "") : "";
  const source = run ? recallSource(run.id) : undefined;
  const canRestart = source !== undefined;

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
      // Superseded (reset, another start): this answer belongs to nobody, and busy is someone else's.
      if (gen !== generation.current) return false;
      busy.current = false;
      inFlight.current = null;
      setStarting(false);
      if (!result.ok) {
        setNotice(noticeFor(result.error));
        return false;
      }
      rememberSource(result.runId, found.source);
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
      // Its own address, without a remount: the stream and the composer carry on.
      if (window.location.pathname !== checkPath(result.runId)) window.history.pushState(null, "", checkPath(result.runId));
      return true;
    },
    [write, post],
  );

  // The run a stop is under way for. It stays set after the server answers until the run's own end arrives.
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  const stopBusy = useRef<string | null>(null);
  const stop = useCallback(async (): Promise<void> => {
    const id = latest.current.current;
    if (id === null || stopBusy.current === id) return;
    stopBusy.current = id;
    setStoppingId(id);
    setNotice(null);
    const result = await postStop(id);
    if (result !== "stopped") {
      // Nothing is stopping: the control is back, and the notice says why (the stream shows how a finished check ended).
      stopBusy.current = null;
      setStoppingId(null);
      if (latest.current.current === id) setNotice(stopNotice(result));
    }
  }, [postStop]);

  // A failed stop is only worth saying while the check is still going.
  const shownNotice = notice?.action === "stop" && phase !== "checking" && phase !== "reconnecting" ? null : notice;
  const action = retryAction({ notice: shownNotice, problem, canRestart });

  const retryStream = stream.retry;
  function retry() {
    if (action === "start" && attempt.current) void start(attempt.current);
    else if (action === "stop") void stop();
    else if (action === "reconnect") retryStream();
    else if (action === "restart" && run && source) {
      void start(source.kind === "file" ? { file: source.file, mode: run.mode } : { text: source.text, name: source.name, mode: run.mode });
    }
  }

  const reset = useCallback(() => {
    supersede();
    write({ ...latest.current, current: null });
    if (window.location.pathname !== HOME_PATH) window.history.pushState(null, "", HOME_PATH);
  }, [write, supersede]);

  return {
    ready,
    run,
    startedHere: run !== null && startedHere.some((r) => r.id === run.id),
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
    announcement: run ? (view.status === "stopped" || !problem ? runAnnouncement(view, "live", live) : problem.title) : "",
    starting,
    notice: shownNotice,
    canRetry: action !== null,
    retryUnavailable: run && problem?.action === "restart" && !canRestart ? retryUnavailableCopy(run.pasted) : null,
    start,
    retry,
    stopping: run !== null && stoppingId === run.id && (phase === "checking" || phase === "reconnecting"),
    stop,
    reset,
  };
}
