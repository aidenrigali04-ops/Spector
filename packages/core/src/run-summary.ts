import type { CitationView, RunView } from "./run-view";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function checkedOn(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

const isCase = (c: CitationView) => c.authorityKind === undefined || c.authorityKind === "case";

/**
 * One line over a finished run: "30 citations: 2 problems, 3 need review, 1 unchecked, 24 verified · checked Dec 4, 2026".
 * Counts cover case citations only; statutes and other authorities are appended as "N other citations unchecked".
 * Wording (R49): what Spector didn't check is "unchecked"; what a run never got to is "not finished".
 * A failed run gets no "checked" date: it wasn't fully checked.
 * Zero-count parts are left out. Worst first, to match the review order.
 * Empty while the run is idle or running (callers show progress instead), and for a failed run with nothing to report.
 */
export function runSummary(view: RunView, checkedAt: string): string {
  if (view.status === "idle" || view.status === "running") return "";

  const cases = view.citations.filter(isCase);
  const others = view.citations.length - cases.length;
  const otherPart = others > 0 ? `${plural(others, "other citation", "other citations")} unchecked` : null;

  if (cases.length === 0) {
    // A failed run never claims there were no case citations: it may have stopped before finding them.
    if (view.status === "failed") return otherPart ?? "";
    return ["No case citations found", otherPart].filter((p) => p !== null).join(" · ");
  }

  const count = (badge: string) => cases.filter((c) => c.badge === badge).length;
  const unverified = count("unverified");
  const caution = count("caution");
  const unchecked = count("out_of_coverage");
  const verified = count("verified");
  const notFinished = cases.filter((c) => c.badge === undefined).length;

  const parts = [
    unverified > 0 ? plural(unverified, "problem", "problems") : null,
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
