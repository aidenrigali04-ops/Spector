import { RunMode, STEP_LABELS, type PipelineStep, type RunEvent } from "@spector/core";
import { startErrorCopy, type RunProblem, type StartError } from "./run-ui";
import type { CheckSource } from "./start-check";

/**
 * The pure parts of a check session (`useCheckSession`): what a start sends, the session's list of
 * recent checks as kept in sessionStorage, the plain stage list for the Steps tab, and what Retry does.
 * Browser-safe and free of React, so it can be tested.
 */

export const NOTHING_TO_CHECK_COPY = "Paste a brief or add a file to check its citations.";
export const CHECKS_OFF_COPY = "Citation checking isn't open yet.";
export const PASTED_NAME = "Pasted text";
export const MAX_RECENT = 20;

/** What `start` takes: pasted text (kept in memory only) or one file, and the mode to run in. */
export type CheckInput = { text: string; name?: string; mode: RunMode } | { file: File; mode: RunMode };

export function sourceFor(input: CheckInput): { source: CheckSource } | { reason: string } {
  if ("file" in input) return { source: { kind: "file", file: input.file } };
  if (!input.text.trim()) return { reason: NOTHING_TO_CHECK_COPY };
  return { source: { kind: "text", text: input.text, name: input.name ?? PASTED_NAME } };
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type PostCheckResult = { ok: true; runId: string } | { ok: false; error: StartError };

/** `POST /api/checks` with a mode: JSON for text, a form upload for a file. `signal` aborts the request. */
export async function postCheck(
  source: CheckSource,
  mode: RunMode,
  { fetch: fetchImpl = (url, init) => fetch(url, init), signal }: { fetch?: FetchLike; signal?: AbortSignal } = {},
): Promise<PostCheckResult> {
  let res: Response;
  try {
    if (source.kind === "file") {
      const form = new FormData();
      form.set("file", source.file, source.file.name);
      form.set("mode", mode);
      res = await fetchImpl("/api/checks", { method: "POST", body: form, signal });
    } else {
      res = await fetchImpl("/api/checks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: source.text, mode }),
        signal,
      });
    }
  } catch {
    return { ok: false, error: startErrorCopy(null, undefined) };
  }
  const body = (await res.json().catch(() => null)) as { runId?: unknown; error?: unknown } | null;
  if (res.ok && typeof body?.runId === "string" && body.runId) return { ok: true, runId: body.runId };
  return { ok: false, error: startErrorCopy(res.ok ? 500 : res.status, typeof body?.error === "string" ? body.error : undefined) };
}

/** A start that didn't produce a run: what to say, and whether Retry can help. */
export interface SessionNotice {
  message: string;
  retry: boolean;
}

export function noticeFor(error: StartError): SessionNotice {
  return error.kind === "disabled" ? { message: CHECKS_OFF_COPY, retry: false } : { message: error.message, retry: error.retry };
}

// ---------------------------------------------------------------------------------------------
// This session's checks, kept in sessionStorage (this tab only). Names and ids only, never the text.

export interface RecentCheck {
  /** The run id. */
  id: string;
  /** The document's name: the file name, or "Pasted text". */
  name: string;
  /** Its size, e.g. "12 KB". */
  size: string;
  pasted: boolean;
  mode: RunMode;
  /** ISO time the check started. */
  startedAt: string;
  /** The one-line run summary, once the run has finished. */
  summary?: string;
}

export interface SessionState {
  /** The run on screen, or null for a new check. */
  current: string | null;
  /** Newest first. */
  recent: RecentCheck[];
}

export const EMPTY_SESSION: SessionState = { current: null, recent: [] };

function parseRecent(raw: unknown): RecentCheck | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const mode = RunMode.safeParse(r.mode);
  if (typeof r.id !== "string" || !r.id || typeof r.name !== "string" || typeof r.size !== "string") return null;
  if (typeof r.startedAt !== "string" || !mode.success) return null;
  return {
    id: r.id,
    name: r.name,
    size: r.size,
    pasted: r.pasted === true,
    mode: mode.data,
    startedAt: r.startedAt,
    ...(typeof r.summary === "string" && r.summary ? { summary: r.summary } : {}),
  };
}

export function parseSession(raw: string): SessionState {
  if (!raw) return EMPTY_SESSION;
  try {
    const parsed = JSON.parse(raw) as { current?: unknown; recent?: unknown };
    if (!Array.isArray(parsed.recent)) return EMPTY_SESSION;
    const recent = parsed.recent.map(parseRecent).filter((r): r is RecentCheck => r !== null).slice(0, MAX_RECENT);
    const current = typeof parsed.current === "string" && recent.some((r) => r.id === parsed.current) ? parsed.current : null;
    return { current, recent };
  } catch {
    return EMPTY_SESSION;
  }
}

export function serializeSession(state: SessionState): string {
  return JSON.stringify(state);
}

/** A check that just started: newest first, current, listed once. */
export function addRecent(state: SessionState, check: RecentCheck): SessionState {
  return { current: check.id, recent: [check, ...state.recent.filter((r) => r.id !== check.id)].slice(0, MAX_RECENT) };
}

/** Keep a finished run's summary. The same object back when nothing changes. */
export function recordSummary(state: SessionState, id: string, summary: string): SessionState {
  if (!summary) return state;
  const found = state.recent.find((r) => r.id === id);
  if (!found || found.summary === summary) return state;
  return { ...state, recent: state.recent.map((r) => (r.id === id ? { ...r, summary } : r)) };
}

// ---------------------------------------------------------------------------------------------
// Steps

export interface StepRow {
  step: PipelineStep;
  label: string;
  state: "running" | "done";
}

/** Each stage once, in the order it started: running until its step_completed arrives. */
export function stepsFromEvents(events: readonly RunEvent[]): StepRow[] {
  const rows = new Map<PipelineStep, StepRow>();
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    if (e.type === "step_started" && !rows.has(e.step)) {
      rows.set(e.step, { step: e.step, label: STEP_LABELS[e.step], state: "running" });
    } else if (e.type === "step_completed") {
      const row = rows.get(e.step) ?? { step: e.step, label: STEP_LABELS[e.step], state: "done" as const };
      rows.set(e.step, { ...row, state: "done" });
    }
  }
  return [...rows.values()];
}

// ---------------------------------------------------------------------------------------------
// Retry

/**
 * What Retry does: start again after a start that failed for a retryable reason; reopen a lost stream;
 * or start the same document again, which needs it still in memory (a refresh forgets pasted text).
 */
export function retryAction(s: {
  notice: SessionNotice | null;
  problem: RunProblem | null;
  canRestart: boolean;
}): "start" | "reconnect" | "restart" | null {
  if (s.notice) return s.notice.retry ? "start" : null;
  if (s.problem?.action === "reconnect") return "reconnect";
  if (s.problem?.action === "restart" && s.canRestart) return "restart";
  return null;
}
