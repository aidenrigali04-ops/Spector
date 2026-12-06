import { decidingReason, runSummary, type RunView } from "@spector/core";
import { clsx } from "clsx";
import { ChevronRight, RotateCcw } from "lucide-react";
import { problemCitations, type RunProblem } from "@/lib/run-ui";
import { BADGE_UI } from "./trust-badge";

/**
 * Under the document card once a run is over (spec §6.6): the one-line summary and the problems, each
 * opening its row in the panel. A run that didn't finish says so plainly, offers Retry, and keeps what it
 * found, marked incomplete. Nothing shows while the run is going: the strip carries progress.
 */
export function RunSummary({
  view,
  checkedAt,
  incomplete,
  problem,
  onOpenCitation,
  onProblemAction,
  retryUnavailable,
}: {
  view: RunView;
  checkedAt: string | null;
  incomplete: boolean;
  problem: RunProblem | null;
  onOpenCitation: (id: string) => void;
  onProblemAction: (action: RunProblem["action"]) => void;
  retryUnavailable?: string;
}) {
  if (view.status !== "done" && !incomplete) return null;

  // An incomplete run reads as stopped, so the summary counts "not finished" and prints no checked date,
  // even when its stream ended without a final event.
  const summary = checkedAt ? runSummary(incomplete ? { ...view, status: "failed" } : view, checkedAt) : "";
  const problems = problemCitations(view);

  return (
    <section aria-label="Check summary" className="flex w-full flex-col gap-3">
      {problem ? (
        <div role="alert" className="rounded-[16px] border border-border bg-surface-2 px-4 py-3 text-sm">
          <p className="font-medium">{problem.title}</p>
          <p className="mt-0.5 text-muted">{problem.detail}</p>
          {problem.action === "restart" && retryUnavailable ? (
            <p className="mt-1 text-muted">{retryUnavailable}</p>
          ) : (
            <button
              type="button"
              onClick={() => onProblemAction(problem.action)}
              className="mt-2 inline-flex h-11 items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-medium text-accent-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <RotateCcw aria-hidden className="size-4" />
              Retry
            </button>
          )}
        </div>
      ) : null}

      {summary ? (
        <p className="text-sm">
          {incomplete ? (
            <span className="mr-2 inline-flex items-center rounded-full bg-trust-caution-bg px-2 py-0.5 text-xs font-medium text-trust-caution">
              Incomplete
            </span>
          ) : null}
          {summary}
        </p>
      ) : null}

      {problems.length > 0 ? (
        <ul aria-label="Problems to review" className="flex flex-col overflow-hidden rounded-[16px] border border-border bg-surface">
          {problems.map((c) => {
            const ui = BADGE_UI[c.badge!];
            const reason = decidingReason(c);
            return (
              <li key={c.id} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  onClick={() => onOpenCitation(c.id)}
                  className="flex min-h-11 w-full items-start gap-3 px-4 py-3 text-left hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                >
                  <ui.Icon aria-hidden className={clsx("mt-0.5 size-4 shrink-0", ui.text)} strokeWidth={2.25} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-serif text-[15px] leading-snug break-words">{c.rawText}</span>
                    <span className="mt-0.5 block text-[13px] text-muted">
                      <span className={clsx("font-medium", ui.text)}>{ui.label}</span>
                      {reason ? ` · ${reason}` : ""}
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
                  <span className="sr-only">Open in the verification panel</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
