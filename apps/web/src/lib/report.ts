import { bottomLine, resultStatus } from "@/components/results/results";
import { CHECK_KINDS, CHECK_LABELS, MODE_LABELS, NOT_A_CITATOR, decidingReason, type CheckOutcome, type CheckState, type RunMode, type RunView } from "@spector/core";

/**
 * The report's words, pure and browser-safe: the copied summary and the printable page read from here, so
 * they never disagree. No provider or model name appears in any of it.
 */

export interface ReportMeta {
  documentName: string;
  mode: RunMode;
  state: CheckState;
  /** When the check ended (ISO), or null. */
  checkedAt: string | null;
}

export const REPORT_NOT_READY_COPY = "The report is ready when the check finishes.";
export const REPORT_FIXTURE_COPY = "This copy of Spector uses recorded data for testing. These are not real results.";
export const SUMMARY_COPIED_COPY = "Summary copied";
export const REPORT_UNREADABLE_COPY = "Spector couldn't read this check's results. Go back to the check and try again.";
export const SUMMARY_COPY_FAILED_COPY = "Couldn't copy. Open the report and select the text.";
/** The failure line when there is no report to open: the summary text is shown instead, to select. */
export const SUMMARY_COPY_BY_HAND_COPY = "Couldn't copy. Select the summary text and copy it by hand.";

/** How each check's outcome reads on the report (R49: what Spector didn't check is "Unchecked"). */
export const OUTCOME_WORDS: Readonly<Record<CheckOutcome, string>> = {
  pass: "Passed",
  not_applicable: "Not applicable",
  warn: "Needs a look",
  uncertain: "Uncertain",
  fail: "Failed",
  out_of_coverage: "Unchecked",
};

/** "Dec 6, 2026" (UTC, as `runSummary` writes it), or null when `iso` isn't a date. */
export function reportDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** "Quick · Checked Dec 6, 2026", "Thorough · Stopped Dec 6, 2026" or "Quick · Not finished". */
export function reportMetaLine(meta: ReportMeta): string {
  const date = reportDate(meta.checkedAt);
  const mode = MODE_LABELS[meta.mode];
  switch (meta.state) {
    case "finished":
      return date ? `${mode} · Checked ${date}` : mode;
    case "stopped":
      return date ? `${mode} · Stopped ${date}` : `${mode} · Stopped`;
    case "not_finished":
      return `${mode} · Not finished`;
    case "running":
      return `${mode} · Checking`;
  }
}

/**
 * The view as the report reads it: a check the record says ended without a closing event is shown as
 * ended (stopped, or not finished), the way history counts it.
 */
export function reportView(view: RunView, state: CheckState): RunView {
  const open = view.status === "idle" || view.status === "running";
  if (state === "stopped" && open) return { ...view, status: "stopped" };
  if (state === "not_finished" && open) return { ...view, status: "failed" };
  return view;
}

/** The bottom line: the answer card's own (`bottomLine`), called as the card calls it, so the two never differ. */
export function reportBottomLine(view: RunView, meta: ReportMeta): string {
  return bottomLine(reportView(view, meta.state), true);
}

/**
 * The summary a person copies or prints: name, the mode and date, the bottom line, one line for each
 * citation whose status word (as the answer card shows it) isn't Verified (`<raw text>: <status word>. <deciding
 * reason>`), the verified count and the citator statement. Blocks are separated by a blank line.
 */
export function reportText(view: RunView, meta: ReportMeta): string {
  const settled = meta.state !== "running";
  const statuses = reportView(view, meta.state).citations.map((c) => ({ c, word: resultStatus(c, settled).word }));
  // The words are the card's: a partly verified citation reads Verified there, so it has no line here and is counted.
  const lines = statuses
    .filter(({ word }) => word !== "Verified")
    .map(({ c, word }) => [`${c.rawText}: ${word}.`, decidingReason(c)].filter((p) => p).join(" "));
  const verified = statuses.filter(({ word }) => word === "Verified").length;

  return [
    `${meta.documentName}\n${reportMetaLine(meta)}`,
    reportBottomLine(view, meta),
    lines.join("\n"),
    `${verified} verified.`,
    NOT_A_CITATOR,
  ]
    .filter((b) => b !== "")
    .join("\n\n");
}

/** One citation's checks in the report's order: label, result word and reason, for each check that ran. */
export function reportChecks(c: RunView["citations"][number]): { kind: (typeof CHECK_KINDS)[number]; label: string; word: string; reason: string }[] {
  return CHECK_KINDS.flatMap((kind) => {
    const check = c.checks[kind];
    return check ? [{ kind, label: CHECK_LABELS[kind], word: OUTCOME_WORDS[check.outcome], reason: check.reason }] : [];
  });
}
