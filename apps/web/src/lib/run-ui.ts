import {
  isPartlyVerified,
  sortCitationsForReview,
  type Badge,
  type CitationView,
  type RunEvent,
  type RunView,
} from "@spector/core";

/**
 * Pure view logic for a cite-check run in the app: status text, row kinds, the problems list and the
 * copy for start errors. Browser-safe and kept out of the components so it can be tested.
 */

export type RunSource = "sample" | "live";

/** The stream's connection: opening, receiving, dropped and reconnecting ("error"), or over for good. */
export type StreamConnection = "connecting" | "open" | "closed" | "error";

/**
 * Why a closed stream closed: the run's final event arrived ("finished"); the server had nothing more and
 * no final event ever came ("ended"); the run isn't there ("missing"); or reconnecting gave up
 * ("unreachable").
 */
export type StreamEnd = "finished" | "ended" | "missing" | "unreachable";

export interface LiveState {
  connection: StreamConnection;
  ended: StreamEnd | null;
}

// ---------------------------------------------------------------------------------------------
// Status

/** "12 of 30 checked": a citation counts once it has a badge. Empty before any citation is found. */
export function progressText(view: RunView): string {
  const total = view.citations.length;
  if (total === 0) return "";
  return `${total - view.counts.pending} of ${total} checked`;
}

const withProgress = (lead: string, view: RunView) => [lead, progressText(view)].filter(Boolean).join(" · ");

/**
 * The panel's status. A recording always reads "Sample" (audit 9). A live run reads "Checking" with its
 * progress, never a finished-looking state until `run_completed` has arrived.
 */
export function runStatusText(view: RunView, source: RunSource, live?: LiveState): string {
  if (source === "sample") return "Sample";
  if (view.status === "done") return `Done in ${((view.durationMs ?? 0) / 1000).toFixed(1)}s`;
  if (view.status === "failed") return "Stopped · results incomplete";
  if (live?.connection === "closed") {
    if (live.ended === "missing") return "This check couldn't be found";
    return live.ended === "unreachable" ? "Connection lost · results incomplete" : "Ended early · results incomplete";
  }
  if (live?.connection === "error") return withProgress("Reconnecting…", view);
  return withProgress("Checking", view);
}

/**
 * One phase for everything that shows a live run (card, strip, panel): going, reconnecting, done, or over
 * without finishing. While reconnecting nothing may look healthy (no shimmer).
 */
export type RunPhase = "checking" | "reconnecting" | "done" | "incomplete";

export function runPhase(view: RunView, live: LiveState): RunPhase {
  if (view.status === "done") return "done";
  if (isIncomplete(view, live)) return "incomplete";
  return live.connection === "error" ? "reconnecting" : "checking";
}

/**
 * What the panel's polite live region says: phases only, so it never re-announces on a progress tick.
 * Problem states say nothing here: the column's one alert announces them.
 */
export function runAnnouncement(view: RunView, source: RunSource, live?: LiveState): string {
  if (source === "sample") return view.status === "done" ? "Sample check finished" : "Playing a sample check";
  switch (runPhase(view, live ?? { connection: "open", ended: null })) {
    case "checking":
      return "Checking citations";
    case "reconnecting":
      return "Reconnecting…";
    case "done":
      return "Check finished";
    default:
      return "";
  }
}

/** The run is over but didn't finish: it failed, or its stream closed for good before `run_completed`. */
export function isIncomplete(view: RunView, live: LiveState): boolean {
  if (view.status === "done") return false;
  return view.status === "failed" || live.connection === "closed";
}

export interface RunProblem {
  title: string;
  detail: string;
  /** "restart" starts the check again; "reconnect" reopens the stream of the same run. */
  action: "restart" | "reconnect";
}

const KEPT_COPY = "The results so far are kept, marked incomplete.";

/** What to tell the person when a live run can't go on, or null while it is going (or done). */
export function runProblem(view: RunView, live: LiveState): RunProblem | null {
  if (view.status === "done") return null;
  if (view.status === "failed") {
    return {
      title: "This check stopped before it finished.",
      detail: view.error || "Something went wrong. Please try again.",
      action: "restart",
    };
  }
  if (live.connection !== "closed") return null;
  switch (live.ended) {
    case "missing":
      return {
        title: "This check couldn't be found.",
        detail: "It may have expired. Start it again to see its results.",
        action: "restart",
      };
    case "unreachable":
      return { title: "The connection to this check was lost.", detail: KEPT_COPY, action: "reconnect" };
    default:
      return { title: "This check ended before it finished.", detail: KEPT_COPY, action: "restart" };
  }
}

// ---------------------------------------------------------------------------------------------
// Rows

export type RowKind = Badge | "partly_verified" | "pending" | "unfinished";

/**
 * Labels for the row kinds that aren't a badge. Badges use the trust badge's own label; the grey badge
 * reads "Unchecked" (R49), whether the citation is a statute, past the run's limit or outside coverage.
 */
export const ROW_LABELS = {
  partly_verified: "Partly verified",
  pending: "Checking",
  unfinished: "Not finished",
} as const satisfies Partial<Record<RowKind, string>>;

/** How a row reads. `settled`: the run is over, so a row with no badge will not get one. */
export function rowKind(c: CitationView, settled: boolean): RowKind {
  if (c.badge === undefined) return settled ? "unfinished" : "pending";
  if (isPartlyVerified(c)) return "partly_verified";
  return c.badge;
}

function formatDay(iso: string): string | null {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** "Dec 4, 2026": the date a verified citation's treatment was checked as of (audit 2). */
export function verifiedAsOf(c: CitationView): string | null {
  if (c.badge !== "verified") return null;
  const m = /as of (\d{4}-\d{2}-\d{2})/.exec(c.checks.treatment?.reason ?? "");
  return m ? formatDay(m[1]!) : null;
}

/** Problems, then what needs review, each in found order: the list under a finished run's summary. */
export function problemCitations(view: RunView): CitationView[] {
  return sortCitationsForReview(view.citations).filter((c) => c.badge === "unverified" || c.badge === "caution");
}

/** Each citation's pin cite, as the document gave it. */
export function pinCites(events: readonly RunEvent[]): Map<string, string> {
  const pins = new Map<string, string>();
  for (const e of events) if (e.type === "citation_extracted" && e.pinCite) pins.set(e.citationId, e.pinCite);
  return pins;
}

/** When the run was checked: its `run_completed` time, else its latest event's. */
export function checkedAt(events: readonly RunEvent[]): string | null {
  return events.find((e) => e.type === "run_completed")?.at ?? events.at(-1)?.at ?? null;
}

// ---------------------------------------------------------------------------------------------
// Starting a check

/** The server's upload limit (the start route answers 413 above it) and its wording. */
export const UPLOAD_LIMIT_BYTES = 4 * 1024 * 1024;
export const TOO_LARGE_COPY = "Files up to 4 MB for now";

const READABLE = /\.(pdf|docx?|txt)$/i;

/** Why a chosen file can't be checked, before it is sent; null when it can be. */
export function fileProblem(file: { name: string; size: number; type: string }): string | null {
  if (!READABLE.test(file.name) && !file.type.startsWith("image/")) {
    return `${file.name} can't be read here. Add a PDF, Word file, text file or photo.`;
  }
  if (file.size > UPLOAD_LIMIT_BYTES) return TOO_LARGE_COPY;
  return null;
}

/** Retry after a refresh: the document was kept in memory only, so it has to be given again. */
export function retryUnavailableCopy(pasted: boolean): string {
  return pasted ? "To check it again, paste the text again." : "To check it again, add the file again.";
}

export const START_FAILED_COPY = "Spector couldn't start the check. Please try again.";
export const NETWORK_ERROR_COPY = "Spector couldn't be reached. Check your connection, then try again.";

/** Statuses whose message the server wrote for people: shown as it is. */
const SHOWN = new Set([400, 413, 422, 429]);

export type StartError = { kind: "disabled" } | { kind: "error"; message: string; retry: boolean };

/**
 * What to show when `POST /api/checks` doesn't answer with a run. `status` is null when the request never
 * got an answer. 404: checks are off, so the sample stays.
 */
export function startErrorCopy(status: number | null, message: string | undefined): StartError {
  if (status === null) return { kind: "error", message: NETWORK_ERROR_COPY, retry: true };
  if (status === 404) return { kind: "disabled" };
  // Retrying the same file can't succeed, so even a bare 413 gets the limit and no Retry.
  if (status === 413) return { kind: "error", message: message?.trim() || TOO_LARGE_COPY, retry: false };
  if (SHOWN.has(status) && message?.trim()) return { kind: "error", message: message.trim(), retry: false };
  return { kind: "error", message: START_FAILED_COPY, retry: true };
}

// ---------------------------------------------------------------------------------------------

export function formatBytes(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
