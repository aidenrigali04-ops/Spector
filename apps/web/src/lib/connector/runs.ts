import "server-only";
import { getRun } from "workflow/api";
import { connectorFindings, reduceRun, type ConnectorFindings, type RunMode, type RunView } from "@spector/core";
import { PostgresConnectorLinks, serverQueryable, type ConnectorLink } from "@spector/db";
import { workflowRuns, type RunLookup } from "@/lib/check-history";
import { startCheckRun, type StartRefusal } from "@/lib/check-start";
import { CHECKS_UNAVAILABLE_COPY } from "@/lib/check-viewer";
import { STOP_REASON, UPLOAD_LIMIT_BYTES, type DailyRunCounter } from "@/lib/checks-server";
import { firmDbFromEnv } from "@/lib/db";
import { connectorDemoCounter, connectorRunCounter } from "@/lib/shared-stores";
import { connectorSettings, type ConnectorSettings } from "./settings";

type Env = Record<string, string | undefined>;

/**
 * Checks started through a connector link. A run starts by the site's own path (`startCheckRun`: same gates, same
 * daily cap, same workflow), under the link's own daily cap, and is recorded in `connector_runs` so only that link
 * reads it. The draft's text goes into the workflow input and nowhere else: never a log, a message or a table.
 */
export const DRAFT_NAME = "Draft from your assistant";
export const EMPTY_DRAFT_COPY = "There was no text to check. Send the draft's full text.";
export const TOO_LONG_COPY = `This draft is over Spector's ${Math.round(UPLOAD_LIMIT_BYTES / (1024 * 1024))} MB limit. Send it in parts.`;
export const DEMO_CAP_COPY = "Spector's free demo has reached today's checks. Try again tomorrow, or sign in at Spector to keep going.";
export const LINK_CAP_COPY = "This link has reached today's checks. It resets tomorrow.";
export const NOT_FOUND_COPY = "This check wasn't found.";

/** What a connector tool answers: a check's findings, or one plain sentence. */
export type ConnectorAnswer = { kind: "findings"; runId: string; findings: ConnectorFindings } | { kind: "message"; text: string };

const message = (text: string): ConnectorAnswer => ({ kind: "message", text });

export interface RunsDeps {
  settings: ConnectorSettings;
  /** The largest draft, in bytes: the site's own limit for pasted text. */
  maxBytes: number;
  counter(linkId: string, cap: number): DailyRunCounter;
  /** All demo links together (`connectorDemoCounter`). */
  demoCounter(cap: number): DailyRunCounter;
  start(c: { text: string; mode: RunMode }): Promise<{ ok: true; runId: string } | StartRefusal>;
  cancel(runId: string): Promise<void>;
  store: Pick<PostgresConnectorLinks, "addRun" | "ownsRun">;
  runs: Pick<RunLookup, "status" | "events">;
  now(): Date;
  sleep(ms: number): Promise<void>;
}

export function runsDepsFromEnv(env: Env = process.env): RunsDeps {
  return {
    settings: connectorSettings(env),
    maxBytes: UPLOAD_LIMIT_BYTES,
    counter: (linkId, cap) => connectorRunCounter(linkId, cap, env),
    demoCounter: (cap) => connectorDemoCounter(cap, env),
    start: (c) => startCheckRun(env, { documentName: DRAFT_NAME, text: c.text, mode: c.mode }),
    cancel: async (runId) => {
      await getRun(runId).cancel({ cancelReason: STOP_REASON });
    },
    store: new PostgresConnectorLinks(serverQueryable(() => firmDbFromEnv(env))),
    runs: workflowRuns,
    now: () => new Date(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

const RUN_ID = /^[A-Za-z0-9_-]{1,128}$/;
const ENDED = new Set(["completed", "failed", "cancelled"]);
const POLL_MS = 1000;

/**
 * The run as it stands. The world's word settles a run whose events stop short: a cancelled run reads as stopped
 * and a failed one as not finished, never as still running. Null when the run's saved data is gone.
 */
async function viewOf(deps: Pick<RunsDeps, "runs">, runId: string): Promise<RunView | null> {
  const status = await deps.runs.status(runId);
  const events = status === null ? null : await deps.runs.events(runId);
  if (!events) return null;
  const view = reduceRun(events);
  const open = view.status === "idle" || view.status === "running";
  if (!open || !status || !ENDED.has(status)) return view;
  return { ...view, status: status === "cancelled" ? "stopped" : "failed" };
}

async function findingsOf(deps: Pick<RunsDeps, "runs" | "now">, runId: string): Promise<ConnectorAnswer> {
  const view = await viewOf(deps, runId);
  if (!view) return message(NOT_FOUND_COPY);
  return { kind: "findings", runId, findings: connectorFindings(view, deps.now().toISOString()) };
}

/**
 * Starts a quick check on `text` for `link` and waits, at most the configured seconds, for it to finish. Answers
 * the findings as they stand: a check still going comes back as running, to be read again with its id.
 */
export async function startConnectorCheck(deps: RunsDeps, link: ConnectorLink, text: string): Promise<ConnectorAnswer> {
  const draft = typeof text === "string" ? text.trim() : "";
  if (!draft) return message(EMPTY_DRAFT_COPY);
  if (new TextEncoder().encode(draft).byteLength > deps.maxBytes) return message(TOO_LONG_COPY);

  let runId: string;
  try {
    if (!(await deps.counter(link.id, deps.settings.demoDailyRuns).tryStart())) return message(LINK_CAP_COPY);
    // The free demo has its own daily total, below the site's: it can never use up members' checks.
    if (link.kind === "demo" && !(await deps.demoCounter(deps.settings.demoTotalDailyRuns).tryStart())) return message(DEMO_CAP_COPY);
    const started = await deps.start({ text: draft, mode: "quick" });
    if (!started.ok) return message(started.message);
    runId = started.runId;
  } catch {
    // Never the error's own text: it could carry the draft.
    return message(CHECKS_UNAVAILABLE_COPY);
  }

  try {
    await deps.store.addRun(link.id, runId, deps.now());
  } catch {
    // A run its link could never read is cancelled, as the site cancels a check it could not record.
    await deps.cancel(runId).catch(() => console.error(`Spector could not cancel unrecorded connector check ${runId}.`));
    return message(CHECKS_UNAVAILABLE_COPY);
  }

  try {
    const until = deps.now().getTime() + deps.settings.waitSeconds * 1000;
    for (;;) {
      const status = await deps.runs.status(runId);
      if (status === null || ENDED.has(status)) break;
      const left = until - deps.now().getTime();
      if (left <= 0) break;
      await deps.sleep(Math.min(POLL_MS, left));
    }
    return await findingsOf(deps, runId);
  } catch {
    return message(CHECKS_UNAVAILABLE_COPY);
  }
}

/** The findings of a check this link started. Another link's run, or an unknown id, reads as not found. */
export async function readConnectorCheck(deps: Pick<RunsDeps, "store" | "runs" | "now">, link: ConnectorLink, runId: string): Promise<ConnectorAnswer> {
  if (typeof runId !== "string" || !RUN_ID.test(runId)) return message(NOT_FOUND_COPY);
  try {
    if (!(await deps.store.ownsRun(link.id, runId))) return message(NOT_FOUND_COPY);
    return await findingsOf(deps, runId);
  } catch {
    return message(CHECKS_UNAVAILABLE_COPY);
  }
}
