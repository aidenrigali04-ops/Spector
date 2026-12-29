import "server-only";
import { createHash } from "node:crypto";
import { getRun } from "workflow/api";
import { connectorFindings, reduceRun, type ConnectorFindings, type RunEvent, type RunMode, type RunView } from "@spector/core";
import { addCheckRun, PostgresConnectorLinks, serverQueryable, type ConnectorLink } from "@spector/db";
import { workflowRuns, type RunLookup } from "@/lib/check-history";
import { startCheckRun, type StartRefusal } from "@/lib/check-start";
import { CHECKS_UNAVAILABLE_COPY } from "@/lib/check-viewer";
import { STOP_REASON, UPLOAD_LIMIT_BYTES, type DailyRunCounter } from "@/lib/checks-server";
import { firmDbFromEnv } from "@/lib/db";
import { connectorDemoCounter, connectorRunCounter } from "@/lib/shared-stores";
import { clientInDraftWhoDeclinedAi } from "@/server/ai/consent";
import { connectorSettings, type ConnectorSettings } from "./settings";

type Env = Record<string, string | undefined>;

/**
 * Checks started through a connector link. A run starts by the site's own path (`startCheckRun`: same gates, same
 * daily cap, same workflow), under the link's own daily cap, and is recorded in `connector_runs` so only that link
 * reads it. The draft's text goes into the workflow input and nowhere else: never a log, a message or a table.
 */
export const DRAFT_NAME = "Draft from your assistant";
/**
 * The version of a text: the first twelve hex characters of its SHA-256. A report covers one version, so an
 * assistant that adds a citation after the check holds a report that no longer names its draft.
 */
export const versionOf = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);
/** The run's document name carries the version: it travels with the run, into its report and the member's history. */
export const draftName = (version: string): string => `${DRAFT_NAME} (version ${version})`;
const NAMED_VERSION = / \(version ([0-9a-f]{12})\)$/;
/** The version a run was started on; undefined for a run started before versions were kept. */
export function versionOfRun(events: readonly RunEvent[]): string | undefined {
  const started = events.find((e) => e.type === "run_started");
  return (started?.type === "run_started" ? started.documentName : undefined)?.match(NAMED_VERSION)?.[1];
}
export const EMPTY_DRAFT_COPY = "There was no text to check. Send the draft's full text.";
export const TOO_LONG_COPY = `This draft is over Spector's ${Math.round(UPLOAD_LIMIT_BYTES / (1024 * 1024))} MB limit. Send it in parts.`;
export const DEMO_CAP_COPY = "Spector's free demo has reached today's checks. Try again tomorrow, or sign in at Spector to keep going.";
export const LINK_CAP_COPY = "This link has reached today's checks. It resets tomorrow.";
export const NOT_FOUND_COPY = "This check wasn't found.";
/** Without the client's name: the text may give them away by an email alone. */
export const DECLINED_TEXT_COPY = "This text names a client who declined AI use, so Spector didn't check it. Their choice is under AI use on their page in Spector.";

/** What a connector tool answers: a check's findings, or one plain sentence. */
export type ConnectorAnswer =
  | { kind: "findings"; runId: string; findings: ConnectorFindings; /** The version of the text this report covers. */ version?: string; /** A member's saved report. */ reportUrl?: string }
  | { kind: "message"; text: string };

const message = (text: string): ConnectorAnswer => ({ kind: "message", text });

export interface RunsDeps {
  settings: ConnectorSettings;
  /** The largest draft, in bytes: the site's own limit for pasted text. */
  maxBytes: number;
  /** Whether a text names a client who declined AI use, among those this member can open. */
  declined(member: { userId: string; firmId: string }, text: string): Promise<boolean>;
  /** A day's checks under `key`: a demo link's id, or `member:<user id>`. */
  counter(key: string, cap: number): DailyRunCounter;
  /** All demo links together (`connectorDemoCounter`). */
  demoCounter(cap: number): DailyRunCounter;
  start(c: { text: string; mode: RunMode; name: string }): Promise<{ ok: true; runId: string } | StartRefusal>;
  cancel(runId: string): Promise<void>;
  store: Pick<PostgresConnectorLinks, "addRun" | "ownsRun">;
  /** Adds a member's check to their history (`verification_runs`), as that member. Never the draft's text. */
  save(member: { userId: string; firmId: string }, c: { runId: string; startedAt: Date; name: string }): Promise<void>;
  /** The saved report's address. */
  reportUrl(runId: string): string;
  runs: Pick<RunLookup, "status" | "events">;
  /** Whether the run is a check, and not a draft or a Word export the same link started. Left out, every run is read as one. */
  isCheck?(runId: string): Promise<boolean>;
  now(): Date;
  sleep(ms: number): Promise<void>;
}

export function runsDepsFromEnv(env: Env = process.env, origin: string = ""): RunsDeps {
  return {
    settings: connectorSettings(env),
    maxBytes: UPLOAD_LIMIT_BYTES,
    declined: async (member, text) => {
      const db = await firmDbFromEnv(env);
      if (!db) throw new Error("No firm database");
      return (await clientInDraftWhoDeclinedAi(db, member, text)) !== null;
    },
    counter: (linkId, cap) => connectorRunCounter(linkId, cap, env),
    demoCounter: (cap) => connectorDemoCounter(cap, env),
    start: (c) => startCheckRun(env, { documentName: c.name, text: c.text, mode: c.mode }),
    cancel: async (runId) => {
      await getRun(runId).cancel({ cancelReason: STOP_REASON });
    },
    store: new PostgresConnectorLinks(serverQueryable(() => firmDbFromEnv(env))),
    save: async (member, c) => {
      const db = await firmDbFromEnv(env);
      if (!db) throw new Error("No firm database");
      await addCheckRun(db, member, { runRef: c.runId, documentName: c.name, pasted: true, mode: "quick", startedAt: c.startedAt.toISOString() });
    },
    reportUrl: (runId) => `${origin}/checks/${runId}/report`,
    runs: workflowRuns,
    // A run whose kind can't be read is read as before: as a check.
    isCheck: async (runId) => {
      try {
        return (await getRun(runId).workflowName).endsWith("citeCheckWorkflow");
      } catch {
        return true;
      }
    },
    now: () => new Date(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

export const RUN_ID = /^[A-Za-z0-9_-]{1,128}$/;
export const ENDED = new Set(["completed", "failed", "cancelled"]);
export const POLL_MS = 1000;

/**
 * The run as it stands. The world's word settles a run whose events stop short: a cancelled run reads as stopped
 * and a failed one as not finished, never as still running. Null when the run's saved data is gone.
 */
async function viewOf(deps: Pick<RunsDeps, "runs">, runId: string): Promise<{ view: RunView; version: string | undefined } | null> {
  const status = await deps.runs.status(runId);
  const events = status === null ? null : await deps.runs.events(runId);
  if (!events) return null;
  const view = reduceRun(events);
  const version = versionOfRun(events);
  const open = view.status === "idle" || view.status === "running";
  if (!open || !status || !ENDED.has(status)) return { view, version };
  return { view: { ...view, status: status === "cancelled" ? "stopped" : "failed" }, version };
}

/** The member a member's link acts as; null for a demo link. */
export const memberOfLink = (link: ConnectorLink) => (link.kind === "member" && link.ownerId && link.firmId ? { userId: link.ownerId, firmId: link.firmId } : null);

async function findingsOf(deps: Pick<RunsDeps, "runs" | "now" | "reportUrl">, link: ConnectorLink, runId: string): Promise<ConnectorAnswer> {
  const run = await viewOf(deps, runId);
  if (!run) return message(NOT_FOUND_COPY);
  const findings = connectorFindings(run.view, deps.now().toISOString());
  return { kind: "findings", runId, findings, ...(run.version ? { version: run.version } : {}), ...(memberOfLink(link) ? { reportUrl: deps.reportUrl(runId) } : {}) };
}

/**
 * Starts a quick check on `text` for `link` and waits, at most the configured seconds, for it to finish. Answers
 * the findings as they stand: a check still going comes back as running, to be read again with its id.
 * `onStarted` is called once the run is counted, started and recorded: work that belongs beside the check, under
 * the same caps, starts there.
 */
export async function startConnectorCheck(deps: RunsDeps, link: ConnectorLink, text: string, onStarted?: () => void): Promise<ConnectorAnswer> {
  const draft = typeof text === "string" ? text.trim() : "";
  if (!draft) return message(EMPTY_DRAFT_COPY);
  if (new TextEncoder().encode(draft).byteLength > deps.maxBytes) return message(TOO_LONG_COPY);

  const name = draftName(versionOf(draft));
  let runId: string;
  try {
    const member = memberOfLink(link);
    // Before the count: a text that may not be read isn't one of the day's checks.
    if (member && (await deps.declined(member, draft))) return message(DECLINED_TEXT_COPY);
    // A member is counted as a person: five links, or a link turned off and remade, are still one day's checks.
    const counted = member ? deps.counter(`member:${member.userId}`, deps.settings.memberDailyRuns) : deps.counter(link.id, deps.settings.demoDailyRuns);
    if (!(await counted.tryStart())) return message(LINK_CAP_COPY);
    // The free demo has its own daily total, below the site's: it can never use up members' checks.
    if (link.kind === "demo" && !(await deps.demoCounter(deps.settings.demoTotalDailyRuns).tryStart())) return message(DEMO_CAP_COPY);
    const started = await deps.start({ text: draft, mode: "quick", name });
    if (!started.ok) return message(started.message);
    runId = started.runId;
  } catch {
    // Never the error's own text: it could carry the draft.
    return message(CHECKS_UNAVAILABLE_COPY);
  }

  try {
    await deps.store.addRun(link.id, runId, deps.now());
    // A member's check lands in their history, where its report is.
    const member = memberOfLink(link);
    if (member) await deps.save(member, { runId, startedAt: deps.now(), name });
  } catch {
    // A run its link could never read is cancelled, as the site cancels a check it could not record.
    await deps.cancel(runId).catch(() => console.error(`Spector could not cancel unrecorded connector check ${runId}.`));
    return message(CHECKS_UNAVAILABLE_COPY);
  }

  try {
    onStarted?.();
    const until = deps.now().getTime() + deps.settings.waitSeconds * 1000;
    for (;;) {
      const status = await deps.runs.status(runId);
      if (status === null || ENDED.has(status)) break;
      const left = until - deps.now().getTime();
      if (left <= 0) break;
      await deps.sleep(Math.min(POLL_MS, left));
    }
    return await findingsOf(deps, link, runId);
  } catch {
    return message(CHECKS_UNAVAILABLE_COPY);
  }
}

/** The findings of a check this link started. Another link's run, or an unknown id, reads as not found. */
export async function readConnectorCheck(deps: Pick<RunsDeps, "store" | "runs" | "now" | "reportUrl" | "isCheck">, link: ConnectorLink, runId: string): Promise<ConnectorAnswer> {
  if (typeof runId !== "string" || !RUN_ID.test(runId)) return message(NOT_FOUND_COPY);
  try {
    if (!(await deps.store.ownsRun(link.id, runId))) return message(NOT_FOUND_COPY);
    // A draft's or a Word export's id is not a check: it would read as a check that did not finish.
    if (deps.isCheck && !(await deps.isCheck(runId))) return message(NOT_FOUND_COPY);
    return await findingsOf(deps, link, runId);
  } catch {
    return message(CHECKS_UNAVAILABLE_COPY);
  }
}
