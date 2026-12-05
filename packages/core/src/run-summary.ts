import type { RunView } from "./run-view";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function checkedOn(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/**
 * One line over the results: "30 citations: 2 problems, 3 need review, 1 not covered, 24 verified · checked Dec 4, 2026".
 * Zero-count parts are left out. Worst first, to match the review order.
 */
export function runSummary(view: RunView, checkedAt: string): string {
  const total = view.citations.length;
  if (total === 0) return "No case citations found";

  const { unverified, caution, out_of_coverage, verified, pending } = view.counts;
  const parts = [
    pending > 0 ? `${pending} still checking` : null,
    unverified > 0 ? plural(unverified, "problem", "problems") : null,
    caution > 0 ? `${caution} ${caution === 1 ? "needs" : "need"} review` : null,
    out_of_coverage > 0 ? `${out_of_coverage} not covered` : null,
    verified > 0 ? `${verified} verified` : null,
  ].filter((p): p is string => p !== null);

  const date = checkedOn(checkedAt);
  return `${plural(total, "citation", "citations")}: ${parts.join(", ")}${date ? ` · checked ${date}` : ""}`;
}
