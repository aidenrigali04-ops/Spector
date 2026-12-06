import { stepsFromEvents } from "@/lib/check-session";
import { progressText, runStatusText, type LiveState } from "@/lib/run-ui";
import type { RunEvent, RunView } from "@spector/core";
import { Check, LoaderCircle } from "lucide-react";

/**
 * A plain list of the run's stages for the Steps tab, with "N of M checked" and the run's status in
 * words. A stop-gap: U5 replaces it with the real timeline.
 */
export function RunSteps({ events, view, live }: { events: readonly RunEvent[]; view: RunView; live: LiveState }) {
  const steps = stepsFromEvents(events);
  const settled = view.status === "done" || view.status === "failed" || live.connection === "closed";
  const progress = progressText(view);
  return (
    <div className="flex flex-col gap-3 pt-1">
      <p className="text-sm font-medium">{runStatusText(view, "live", live)}</p>
      {steps.length === 0 ? (
        <p className="text-sm leading-6 text-muted-foreground">Waiting for the first step.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {steps.map((s) => {
            // A stage still marked running after the run is over didn't finish.
            const word = s.state === "done" ? "Done" : settled ? "Not finished" : "Running";
            return (
              <li key={s.step} className="flex items-center gap-2.5 text-sm leading-6">
                {s.state === "done" ? (
                  <Check aria-hidden className="size-4 shrink-0 text-success" />
                ) : (
                  <LoaderCircle
                    aria-hidden
                    className={settled ? "size-4 shrink-0 text-muted-foreground" : "size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none"}
                  />
                )}
                <span className="min-w-0 flex-1">{s.label}</span>
                <span className="text-xs text-muted-foreground">{word}</span>
              </li>
            );
          })}
        </ol>
      )}
      {progress ? <p className="text-sm text-muted-foreground">{progress}</p> : null}
    </div>
  );
}
