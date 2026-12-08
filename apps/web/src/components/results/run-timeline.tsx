"use client";

import { STATUS_UI, SegmentedBar, FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";
import { durationText, type StepState, type TimelineStep } from "@/lib/run-timeline";
import type { RunPhase } from "@/lib/run-ui";
import type { CitationView, RunView } from "@spector/core";
import { Check, CircleDashed, Clock3, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { ResultBadge } from "./result-badge";
import { resultStatus, resultStrip, shortCite } from "./results";

/** The words a screen reader hears for each step state (the icons are decorative). */
const STATE_WORD: Record<StepState, string> = {
  done: "Done",
  running: "Running",
  waiting: "Waiting",
  not_started: "Not started",
  unfinished: "Not finished",
};

/** The working treatment: the primary-coloured turning loader, held still while reconnecting or with reduced motion. */
export function WorkingIcon({ moving, className }: { moving: boolean; className?: string }) {
  return (
    <LoaderCircle
      aria-hidden
      className={cn(
        "size-4 shrink-0",
        moving ? "animate-spin text-cta-ink motion-reduce:animate-none" : "text-muted",
        className,
      )}
    />
  );
}

function StepIcon({ state, moving }: { state: StepState; moving: boolean }) {
  switch (state) {
    case "done":
      return <Check aria-hidden className="size-4 shrink-0 text-ok" />;
    case "running":
      return <WorkingIcon moving={moving} />;
    case "waiting":
      return <Clock3 aria-hidden className="size-4 shrink-0 text-muted" />;
    case "unfinished":
      return <CircleDashed aria-hidden className="size-4 shrink-0 text-muted" />;
    default:
      return (
        <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
          <span className="size-1.5 rounded-full bg-line-strong" />
        </span>
      );
  }
}

/**
 * The run's steps as a timeline: one row per step with its state, outcome and duration. `compact` is the
 * card's version; the full one (the Steps tab) joins the icons with a rail and lists each citation under
 * the checking step, each opening its source.
 */
export function RunTimeline({
  steps,
  moving,
  compact = false,
  citations,
  settled = false,
  onOpenCitation,
}: {
  steps: readonly TimelineStep[];
  /** The run is going and the stream is open: a running step's icon turns. */
  moving: boolean;
  compact?: boolean;
  /** Full view only: the citations listed under the checking step. */
  citations?: readonly CitationView[];
  settled?: boolean;
  onOpenCitation?: (id: string) => void;
}) {
  return (
    <ol className={cn("flex flex-col", compact ? "gap-3" : "gap-0")}>
      {steps.map((s, i) => {
        const rail = !compact && i < steps.length - 1;
        const outcome =
          s.state === "unfinished"
            ? [s.outcome, "Not finished"].filter(Boolean).join(". ")
            : s.outcome;
        const showCitations =
          !compact &&
          citations &&
          citations.length > 0 &&
          (s.id === "check" || s.id === "verify") &&
          s.state !== "not_started";
        return (
          <li
            key={s.id}
            className={cn("relative flex gap-3", !compact && "pb-5 last:pb-0")}
            data-step={s.id}
            data-state={s.state}
          >
            {rail ? (
              <span
                aria-hidden
                className="absolute top-6 bottom-1 left-2 w-px -translate-x-1/2 bg-line-strong"
              />
            ) : null}
            <span className="flex h-5 items-center">
              <StepIcon state={s.state} moving={moving} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex items-baseline gap-3">
                <span
                  className={cn(
                    "min-w-0 flex-1 text-sm",
                    s.state === "not_started" ? "text-muted" : "font-medium",
                  )}
                >
                  {s.label}
                  <span className="sr-only">: {STATE_WORD[s.state]}</span>
                </span>
                {s.durationMs !== undefined ? (
                  <span className="shrink-0 text-xs text-muted tabular-nums">
                    {durationText(s.durationMs)}
                  </span>
                ) : null}
              </div>
              {outcome ? <p className="text-xs text-muted">{outcome}</p> : null}
              {showCitations ? (
                <ul className="-mx-2 mt-1 flex flex-col" aria-label="Citations">
                  {citations.map((c) => (
                    <li key={c.id}>
                      <CitationLine
                        citation={c}
                        settled={settled}
                        moving={moving}
                        onOpen={onOpenCitation}
                      />
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function CitationLine({
  citation,
  settled,
  moving,
  onOpen,
}: {
  citation: CitationView;
  settled: boolean;
  moving: boolean;
  onOpen?: (id: string) => void;
}) {
  const status = resultStatus(citation, settled);
  const content = (
    <>
      <span className="min-w-0 flex-1 truncate text-sm">{shortCite(citation.rawText)}</span>
      {status.kind === "pending" ? (
        <span className="shrink-0 text-xs text-muted">{status.word}</span>
      ) : (
        <span className="shrink-0">
          <ResultBadge status={status} live={moving} />
        </span>
      )}
    </>
  );
  const row = "flex min-h-11 w-full items-center gap-3 rounded-md px-2 py-2 text-left";
  return onOpen ? (
    <button
      type="button"
      onClick={() => onOpen(citation.id)}
      className={cn(
        row,
        "cursor-pointer transition-colors hover:bg-surface",
        FOCUS_RING,
        "focus-visible:outline-offset-[-2px]",
      )}
    >
      {content}
    </button>
  ) : (
    <div className={row}>{content}</div>
  );
}

/** The count per result, problems first, each with its status icon and colour, then those still checking. */
export function ResultStripLine({
  view,
  phase,
  placeholder,
}: {
  view: RunView;
  phase: RunPhase;
  placeholder?: string | null;
}) {
  const strip = resultStrip(view, phase);
  if (strip.total === 0) {
    return placeholder ? <p className="text-sm text-muted">{placeholder}</p> : null;
  }
  return (
    <p data-testid="result-strip" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="font-medium">
        {strip.total} {strip.total === 1 ? "citation" : "citations"}
      </span>
      {strip.items.map(({ kind, count }) => {
        const { Icon, label, text } = STATUS_UI[kind];
        return (
          <span
            key={kind}
            data-status={kind}
            className={cn("inline-flex items-center gap-1", text)}
          >
            <Icon aria-hidden className="size-3.5" strokeWidth={2.25} />
            {count} {label}
          </span>
        );
      })}
      {strip.pending ? (
        <span className="text-muted">
          {strip.pending.count} {strip.pending.word}
        </span>
      ) : null}
    </p>
  );
}

/** One segment per citation in document order, in its result's colour; the rest in the track colour. */
export function ResultBar({ view, phase }: { view: RunView; phase: RunPhase }) {
  const strip = resultStrip(view, phase);
  if (strip.total === 0) return null;
  const over = phase === "done" || phase === "incomplete";
  const segments = view.citations.map((c) => {
    const kind = resultStatus(c, over).kind;
    return {
      key: c.id,
      tone: kind === "pending" || kind === "unfinished" ? undefined : STATUS_UI[kind].dot,
    };
  });
  return <SegmentedBar segments={segments} label={strip.text} />;
}

/** The time now, ticking each second while `active`. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}
