"use client";

import { Button, Card, FOCUS_RING } from "@/components/ui";
import { usePreview } from "@/components/shell/preview-state";
import { cn } from "@/lib/cn";
import {
  buildTimeline,
  clockText,
  durationText,
  runStartedAt,
  runTotalMs,
  stepsSummary,
  type TimelineStep,
} from "@/lib/run-timeline";
import type { RunPhase } from "@/lib/run-ui";
import { NOT_A_CITATOR, type CitationView, type RunEvent, type RunView } from "@spector/core";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { ResultBadge } from "./result-badge";
import {
  ATTENTION_SHOWN,
  attentionCitations,
  bottomLine,
  citationReason,
  resultStatus,
  shortCite,
} from "./results";
import { ResultBar, ResultStripLine, RunTimeline, useNow, WorkingIcon } from "./run-timeline";

/**
 * The answer to a check, in the chat column, in the plan's order:
 * 1. the bottom line (the card's most prominent element), then the count per result and the bar;
 * 2. what needs attention: up to three problems, most serious first, each opening its citation in the
 *    Sources tab, the rest under "More";
 * 3. the steps, folded;
 * 4. one primary action, "Open the report" (the Document tab, with Sources and Steps beside it);
 * 5. the citator statement, muted.
 * While the run is going the bottom line is "Checking citations" with the time so far, a line says what is
 * happening now, and problems are listed as they arrive. The Steps tab is the full live view.
 */
export function AnswerCard({
  view,
  events,
  phase,
  problem,
}: {
  view: RunView;
  /** The run's events so far, for its steps, its time and a wait on a source. */
  events: readonly RunEvent[];
  phase: RunPhase;
  /** What went wrong and the way to retry, when the run stopped (the workspace builds it). */
  problem?: ReactNode;
}) {
  const preview = usePreview();
  const over = phase === "done" || phase === "incomplete";
  const problems = attentionCitations(view);
  const timeline = useMemo(() => buildTimeline(events, view, phase), [events, view, phase]);
  const now = useNow(!over);
  const startedAt = runStartedAt(events);
  const elapsed = over ? runTotalMs(events, view) : startedAt === null ? null : now - startedAt;
  const placeholder = over
    ? null
    : timeline.steps.some((s) => s.id === "find_citations" && s.state !== "not_started")
      ? "Finding citations"
      : "Reading the document";

  return (
    <Card aria-label="Check results" role="region" className="gap-6 p-5">
      <div className="flex flex-col gap-3">
        {over ? (
          <p data-testid="bottom-line" className="text-lg font-medium tracking-headline">
            {bottomLine(view, true)}
          </p>
        ) : (
          <div className="flex items-center gap-3">
            <p
              data-testid="bottom-line"
              className="flex min-w-0 flex-1 items-center gap-2 text-lg font-medium tracking-headline"
            >
              <WorkingIcon moving={phase === "checking"} />
              {phase === "reconnecting" ? "Reconnecting…" : "Checking citations"}
            </p>
            {elapsed !== null ? (
              <span
                className="shrink-0 text-sm text-muted tabular-nums"
                aria-label="Time so far"
                suppressHydrationWarning
              >
                {clockText(elapsed)}
              </span>
            ) : null}
          </div>
        )}
        {over && view.citations.length === 0 ? null : (
          <>
            <ResultStripLine view={view} phase={phase} placeholder={placeholder} />
            <ResultBar view={view} phase={phase} />
          </>
        )}
        {timeline.activity && timeline.activity !== placeholder ? (
          <p data-testid="activity" className="text-base text-muted">
            {timeline.activity}
          </p>
        ) : null}
      </div>

      {problem}

      {problems.length > 0 ? <Attention problems={problems} onOpen={preview.openCitation} /> : null}

      {timeline.steps.length > 0 ? (
        <StepsDisclosure
          steps={timeline.steps}
          moving={phase === "checking"}
          summary={
            over
              ? elapsed !== null
                ? `Finished in ${durationText(elapsed)}`
                : ""
              : stepsSummary(timeline.steps)
          }
          onOpenFull={() => preview.show("steps", { user: true })}
        />
      ) : null}

      {over ? (
        <div className="flex flex-col items-start gap-3">
          {view.citations.length > 0 ? (
            <Button variant="primary" onClick={() => preview.show("document", { user: true })}>
              Open the report
            </Button>
          ) : null}
          <p className="max-w-prose text-xs text-muted">{NOT_A_CITATOR}</p>
        </div>
      ) : null}
    </Card>
  );
}

/** "Steps" folded inside the card: a summary beside it, the compact timeline under it, and the way to the full view. */
function StepsDisclosure({
  steps,
  moving,
  summary,
  onOpenFull,
}: {
  steps: readonly TimelineStep[];
  moving: boolean;
  summary: string;
  onOpenFull: () => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <section className="flex flex-col gap-3">
      {/* The row bleeds 12px into the card's padding so its text lines up with the bottom line. */}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "-mx-3 flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-3 text-left text-sm transition-colors hover:bg-surface",
          FOCUS_RING,
          "focus-visible:outline-offset-[-2px]",
        )}
      >
        <ChevronRight
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-muted transition-transform motion-reduce:transition-none",
            open && "rotate-90",
          )}
        />
        <span className="font-medium">Steps</span>
        {summary ? <span className="ml-auto text-muted tabular-nums">{summary}</span> : null}
      </button>
      <div id={panelId} hidden={!open} className="flex flex-col gap-3">
        <RunTimeline steps={steps} moving={moving} compact />
        <div>
          <Button variant="link" size="sm" className="px-0" onClick={onOpenFull}>
            Open the full view
          </Button>
        </div>
      </div>
    </section>
  );
}

function Attention({
  problems,
  onOpen,
}: {
  problems: CitationView[];
  onOpen: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const headingId = useId();
  const listId = useId();
  const shown = expanded ? problems : problems.slice(0, ATTENTION_SHOWN);
  const hidden = problems.length - ATTENTION_SHOWN;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-sm font-medium text-muted">
        What needs attention
      </h3>
      {/* Rows bleed 12px into the card's padding so their text lines up with the bottom line. */}
      <ul id={listId} data-testid="attention" className="-mx-3 flex flex-col">
        {shown.map((c) => (
          <li key={c.id}>
            <ProblemRow citation={c} onOpen={onOpen} />
          </li>
        ))}
      </ul>
      {hidden > 0 ? (
        <div>
          <Button
            variant="ghost"
            size="sm"
            className="-ml-3 text-muted"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded((e) => !e)}
          >
            {expanded ? "Fewer" : `More (${hidden})`}
            <ChevronDown
              aria-hidden
              className={cn(
                "transition-transform motion-reduce:transition-none",
                expanded && "rotate-180",
              )}
            />
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function ProblemRow({
  citation,
  onOpen,
}: {
  citation: CitationView;
  onOpen: (id: string) => void;
}) {
  const status = resultStatus(citation, true);
  return (
    <button
      type="button"
      onClick={() => onOpen(citation.id)}
      className={cn(
        "group flex min-h-11 w-full cursor-pointer items-start gap-3 rounded-md px-3 py-3 text-left transition-colors hover:bg-surface",
        FOCUS_RING,
        "focus-visible:outline-offset-[-2px]",
      )}
    >
      {/* Badge beside the text from 640px; above it on a phone, so the reason keeps its width. */}
      <span className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:gap-3">
        <span className="shrink-0 sm:w-28">
          <ResultBadge status={status} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate text-sm font-medium">{shortCite(citation.rawText)}</span>
          <span className="line-clamp-2 text-sm text-muted">{citationReason(citation, true)}</span>
        </span>
      </span>
      <ChevronRight
        aria-hidden
        className="mt-0.5 size-4 shrink-0 text-muted group-hover:text-ink"
      />
    </button>
  );
}
