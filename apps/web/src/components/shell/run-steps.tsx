import { stepsFromEvents } from "@/lib/check-session";
import { progressText, runPhase, runStatusText, type LiveState } from "@/lib/run-ui";
import type { RunEvent, RunView } from "@spector/core";
import { Check, Clock3, LoaderCircle } from "lucide-react";

/**
 * A plain list of the run's stages for the Steps tab, with "N of M checked" and the run's status in words.
 */
export function RunSteps({ events, view, live }: { events: readonly RunEvent[]; view: RunView; live: LiveState }) {
  const steps = stepsFromEvents(events);
  const settled = view.status === "done" || view.status === "failed" || live.connection === "closed";
  const progress = progressText(view);
  // Only live checking turns. While reconnecting a running stage holds still, as the badges do.
  const reconnecting = runPhase(view, live) === "reconnecting";
  return (
    <div className="flex flex-col gap-4">
      <p className="text-body font-medium">{runStatusText(view, "live", live)}</p>
      {steps.length === 0 ? (
        <p className="text-small text-muted-foreground">Waiting for the first step.</p>
      ) : (
        <ol className="flex flex-col border-t border-border">
          {steps.map((s) => {
            // A stage still marked running after the run is over didn't finish.
            const word = s.state === "done" ? "Done" : settled ? "Not finished" : "Running";
            return (
              <li key={s.step} className="flex items-baseline gap-2 border-b border-border py-3 text-small">
                {s.state === "done" ? (
                  <Check aria-hidden className="size-4 shrink-0 self-center text-success" />
                ) : reconnecting ? (
                  <Clock3 aria-hidden className="size-4 shrink-0 self-center text-muted-foreground" />
                ) : (
                  <LoaderCircle
                    aria-hidden
                    className={
                      settled
                        ? "size-4 shrink-0 self-center text-muted-foreground"
                        : "size-4 shrink-0 animate-spin self-center text-primary motion-reduce:animate-none"
                    }
                  />
                )}
                <span className="min-w-0 flex-1">{s.label}</span>
                <span className="text-small text-muted-foreground">{word}</span>
              </li>
            );
          })}
        </ol>
      )}
      {progress ? <p className="text-small text-muted-foreground">{progress}</p> : null}
    </div>
  );
}
