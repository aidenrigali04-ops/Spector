"use client";

import { RunTimeline, useNow } from "@/components/results/run-timeline";
import {
  buildTimeline,
  clockText,
  durationText,
  runStartedAt,
  runTotalMs,
} from "@/lib/run-timeline";
import { runPhase, type LiveState } from "@/lib/run-ui";
import type { RunEvent, RunView } from "@spector/core";
import { useContext, useMemo } from "react";
import { PreviewContext } from "./preview-state";

/**
 * The Steps tab: the run's full timeline, with the status and the time so far (or in all) at the top, and
 * under "Checking citations" one line per citation, each opening its source in the Sources tab.
 */
export function RunSteps({
  events,
  view,
  live,
}: {
  events: readonly RunEvent[];
  view: RunView;
  live: LiveState;
}) {
  const preview = useContext(PreviewContext);
  const phase = runPhase(view, live);
  const over = phase === "done" || phase === "incomplete";
  const timeline = useMemo(() => buildTimeline(events, view, phase), [events, view, phase]);
  const now = useNow(!over);
  const startedAt = runStartedAt(events);
  const elapsed = over ? runTotalMs(events, view) : startedAt === null ? null : now - startedAt;
  const status =
    phase === "done"
      ? "Finished"
      : phase === "incomplete"
        ? "Not finished"
        : phase === "reconnecting"
          ? "Reconnecting…"
          : "Checking citations";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        {/* The running step's icon is the one that turns here. */}
        <p className="min-w-0 flex-1 text-base font-medium">{status}</p>
        {elapsed !== null ? (
          <span className="shrink-0 text-sm text-muted tabular-nums" suppressHydrationWarning>
            {over ? `In ${durationText(elapsed)}` : clockText(elapsed)}
          </span>
        ) : null}
      </div>
      {timeline.activity ? <p className="text-sm text-muted">{timeline.activity}</p> : null}
      {timeline.steps.length === 0 ? (
        <p className="text-sm text-muted">Waiting for the first step.</p>
      ) : (
        <RunTimeline
          steps={timeline.steps}
          moving={phase === "checking"}
          citations={view.citations}
          settled={over}
          onOpenCitation={preview?.openCitation}
        />
      )}
    </div>
  );
}
