import type { Badge, RunView } from "@spector/core";
import type { RunPhase } from "@/lib/run-ui";
import { clsx } from "clsx";
import { ChevronRight } from "lucide-react";
import { BADGE_UI } from "./trust-badge";

const ORDER: Badge[] = ["unverified", "caution", "out_of_coverage", "verified"];

/**
 * First line of every answer (UI-PLAN.md §6): what was checked and how it came out, before the prose.
 * Problems are listed first. Opens the live panel. `phase` (a live run's): citations still without a
 * badge read "checking" only while the run is healthy; "Reconnecting…" while the connection is down, and
 * "not finished" once the run stopped without finishing.
 */
export function VerificationStrip({
  run,
  onOpen,
  phase = "checking",
}: {
  run: RunView;
  onOpen?: () => void;
  phase?: RunPhase;
}) {
  const total = run.citations.length;

  if (total === 0 && run.status === "done") {
    return <p className="text-sm text-muted">No citations in this answer.</p>;
  }

  const content = (
    <>
      <span className="font-medium text-text">
        {total} {total === 1 ? "citation" : "citations"}
      </span>
      {ORDER.filter((b) => run.counts[b] > 0).map((b) => {
        const { Icon, label, text } = BADGE_UI[b];
        return (
          <span key={b} className={clsx("inline-flex items-center gap-1", text)}>
            <Icon aria-hidden className="size-3.5" strokeWidth={2.25} />
            {run.counts[b]} {label}
          </span>
        );
      })}
      {run.counts.pending > 0 ? (
        phase === "incomplete" ? (
          <span className="text-muted">{run.counts.pending} not finished</span>
        ) : phase === "reconnecting" ? (
          <span className="text-muted">Reconnecting…</span>
        ) : (
          <span className="thinking-shimmer">{run.counts.pending} checking</span>
        )
      ) : null}
      {onOpen ? (
        <>
          <ChevronRight aria-hidden className="size-4 text-muted" />
          <span className="sr-only">Open the verification panel</span>
        </>
      ) : null}
    </>
  );

  const className = "inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-sm";
  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      className={clsx(
        className,
        "-mx-2 min-h-11 rounded-full px-2 py-1 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent",
      )}
    >
      {content}
    </button>
  ) : (
    <p className={className}>{content}</p>
  );
}
