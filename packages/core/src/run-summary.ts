import { STATUS_WORDS, type StatusWord } from "./badge";
import { citationStatusWord, type CitationView, type RunView } from "./run-view";

/** Where a check stands, as history and a reopened check show it. */
export type CheckState = "running" | "finished" | "stopped" | "not_finished";

export const CHECK_STATE_WORDS: Readonly<Record<CheckState, string>> = {
  running: "Checking",
  finished: "Finished",
  stopped: "Stopped",
  not_finished: "Not finished",
};

/** idle or running → running; done → finished; stopped → stopped; failed → not_finished. */
export function checkState(view: RunView): CheckState {
  switch (view.status) {
    case "idle":
    case "running":
      return "running";
    case "done":
      return "finished";
    case "stopped":
      return "stopped";
    case "failed":
      return "not_finished";
  }
}

/** How many case citations carry each status word, plus those never badged ("Not finished"). */
export type StatusCounts = Record<StatusWord | "Not finished", number>;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function checkedOn(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

const isCase = (c: CitationView) => c.authorityKind === undefined || c.authorityKind === "case";

/** Counts over case citations only, the same ones `runSummary` counts. */
export function statusCounts(view: RunView): StatusCounts {
  const counts = Object.fromEntries([...STATUS_WORDS, "Not finished"].map((w) => [w, 0])) as StatusCounts;
  for (const c of view.citations.filter(isCase)) counts[citationStatusWord(c) ?? "Not finished"] += 1;
  return counts;
}

/**
 * One line over a finished run: "30 citations: 1 not found, 1 mismatch, 3 need review, 1 unchecked, 24 verified · checked Dec 4, 2026".
 * Counts cover case citations only; other authorities are appended as "N other citations unchecked", and a
 * statute, regulation or court rule read in our copy as "N statutes, regulations and rules read against the official text" (its own row says what was found).
 * Wording (R49): what Spector didn't check is "unchecked"; what a run never got to is "not finished".
 * The words are the status words (Not found, Mismatch, Needs review, Unchecked, Verified).
 * The "not a citator" statement is not part of this text: the UI shows `NOT_A_CITATOR` next to it.
 * A failed or stopped run gets no "checked" date: it wasn't fully checked.
 * Zero-count parts are left out. Worst first, to match the review order.
 * Empty while the run is idle or running (callers show progress instead), and for a failed run with nothing to report.
 */
export function runSummary(view: RunView, checkedAt: string): string {
  if (view.status === "idle" || view.status === "running") return "";

  const cases = view.citations.filter(isCase);
  // A statute read in our copy of the Code has an existence result; any other authority was not checked at all.
  const others = view.citations.filter((c) => !isCase(c));
  const read = others.filter((c) => c.checks.existence !== undefined && c.checks.existence.outcome !== "out_of_coverage").length;
  const unread = others.length - read;
  const otherPart =
    [
      read > 0 ? `${read} ${read === 1 ? "statute, regulation or rule" : "statutes, regulations and rules"} read against the official text` : null,
      unread > 0 ? `${plural(unread, "other citation", "other citations")} unchecked` : null,
    ]
      .filter((p) => p !== null)
      .join(" · ") || null;

  if (cases.length === 0) {
    // A failed or stopped run never claims there were no case citations: it may have ended before finding them.
    if (view.status === "failed" || view.status === "stopped") return otherPart ?? "";
    return ["No case citations found", otherPart].filter((p) => p !== null).join(" · ");
  }

  const count = (word: StatusWord) => cases.filter((c) => citationStatusWord(c) === word).length;
  const notFound = count("Not found");
  const mismatch = count("Mismatch");
  const caution = count("Needs review");
  const unchecked = count("Unchecked");
  const verified = count("Verified");
  const notFinished = cases.filter((c) => c.badge === undefined).length;

  const parts = [
    notFound > 0 ? `${notFound} not found` : null,
    mismatch > 0 ? `${mismatch} ${mismatch === 1 ? "mismatch" : "mismatches"}` : null,
    caution > 0 ? `${caution} ${caution === 1 ? "needs" : "need"} review` : null,
    unchecked > 0 ? `${unchecked} unchecked` : null,
    notFinished > 0 ? `${notFinished} not finished` : null,
    verified > 0 ? `${verified} verified` : null,
  ].filter((p): p is string => p !== null);

  const date = view.status === "done" ? checkedOn(checkedAt) : null;
  return [`${plural(cases.length, "citation", "citations")}: ${parts.join(", ")}`, otherPart, date ? `checked ${date}` : null]
    .filter((p) => p !== null)
    .join(" · ");
}
