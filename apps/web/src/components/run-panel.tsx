"use client";

import {
  reduceRun,
  sortCitationsForReview,
  STEP_LABELS,
  type Badge,
  type CitationView,
  type RunEvent,
  type RunTick,
} from "@spector/core";
import { clsx } from "clsx";
import { ChevronDown, CircleDashed, Radio, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { useRunReplay } from "@/lib/use-run-replay";
import { CheckList } from "./check-list";
import { BADGE_UI } from "./trust-badge";

const FILTER_ORDER: Badge[] = ["unverified", "caution", "out_of_coverage", "verified"];

const TICK_TONE: Record<RunTick["tone"], string> = {
  verified: "bg-trust-verified",
  caution: "bg-trust-caution",
  unverified: "bg-trust-unverified",
  out_of_coverage: "bg-trust-grey",
  neutral: "bg-line-strong",
};

/**
 * The Manus-style live panel for one verification run (UI-PLAN.md §7): summary, citations with
 * their checks, and the step timeline you can scrub back through.
 */
export function RunPanel({
  events,
  focusCitationId,
  onRestart,
}: {
  events: readonly RunEvent[];
  focusCitationId?: string;
  onRestart?: () => void;
}) {
  const replay = useRunReplay(events);
  const shown = useMemo(() => events.slice(0, replay.position), [events, replay.position]);
  const view = useMemo(() => reduceRun(shown), [shown]);
  // One timeline mark per event, keyed by position in the log (some events have no tick).
  const marks = useMemo(() => {
    const bySeq = new Map(reduceRun(events).ticks.map((t) => [t.seq, t]));
    return events.map((e) => bySeq.get(e.seq));
  }, [events]);
  const [filter, setFilter] = useState<Badge | "all">("all");
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  const rows = sortCitationsForReview(view.citations).filter(
    (c) => filter === "all" || c.badge === filter,
  );
  const firstProblem =
    view.status === "done" ? rows.find((c) => c.badge === "unverified")?.id : undefined;
  const isExpanded = (c: CitationView) =>
    toggled[c.id] ?? (c.id === focusCitationId || c.id === firstProblem);

  const live = replay.following && view.status === "running";
  const checked = view.citations.length - view.counts.pending;
  const current = view.ticks.at(-1);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pt-1 pb-3 text-sm">
        <span className="font-medium">{view.task ?? "Verification"}</span>
        {live ? (
          <span className="inline-flex items-center gap-1.5 text-accent">
            <Radio aria-hidden className="size-3.5 motion-safe:animate-pulse" />
            Live
          </span>
        ) : !replay.following ? (
          <span className="text-muted">Replay</span>
        ) : view.status === "done" ? (
          <span className="text-muted">Done in {((view.durationMs ?? 0) / 1000).toFixed(1)}s</span>
        ) : view.status === "failed" ? (
          <span className="text-trust-unverified">Stopped</span>
        ) : null}
        <p className="sr-only" aria-live="polite">
          {view.citations.length > 0
            ? `${checked} of ${view.citations.length} citations checked`
            : ""}
        </p>
      </div>

      {view.citations.length > 0 ? (
        <div role="group" aria-label="Show citations" className="flex flex-wrap gap-2 px-5 pb-3">
          <FilterPill active={filter === "all"} onClick={() => setFilter("all")}>
            All {view.citations.length}
          </FilterPill>
          {FILTER_ORDER.filter((b) => view.counts[b] > 0).map((b) => {
            const { Icon, label, text } = BADGE_UI[b];
            return (
              <FilterPill
                key={b}
                active={filter === b}
                onClick={() => setFilter(filter === b ? "all" : b)}
              >
                <Icon aria-hidden className={clsx("size-3.5", text)} strokeWidth={2.25} />
                {view.counts[b]} {label}
              </FilterPill>
            );
          })}
        </div>
      ) : null}

      <ol className="min-h-0 flex-1 overflow-y-auto border-t border-line">
        {view.citations.length === 0 ? (
          <li className="px-5 py-6 text-sm text-muted">
            <span className="thinking-shimmer font-medium">
              {view.currentStep ? STEP_LABELS[view.currentStep] : "Starting"}…
            </span>
          </li>
        ) : null}
        {rows.map((c) => (
          <CitationRow
            key={c.id}
            citation={c}
            expanded={isExpanded(c)}
            onToggle={() => setToggled((t) => ({ ...t, [c.id]: !isExpanded(c) }))}
          />
        ))}
      </ol>

      <Timeline
        marks={marks}
        replay={replay}
        currentLabel={current?.label}
        done={view.status === "done" || view.status === "failed"}
        onRestart={onRestart}
      />
    </div>
  );
}

function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={clsx(
        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors",
        active
          ? "border-text bg-text text-bg"
          : "border-line bg-surface text-text hover:bg-surface-2",
      )}
    >
      {children}
    </button>
  );
}

function CitationRow({
  citation,
  expanded,
  onToggle,
}: {
  citation: CitationView;
  expanded: boolean;
  onToggle: () => void;
}) {
  const ui = citation.badge ? BADGE_UI[citation.badge] : null;
  const Icon = ui?.Icon ?? CircleDashed;
  const panelId = `citation-${citation.id}`;
  return (
    <li className="border-b border-line last:border-b-0">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className="flex min-h-11 w-full items-start gap-3 px-5 py-3 text-left hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      >
        <Icon
          aria-hidden
          className={clsx(
            "mt-0.5 size-4 shrink-0",
            ui?.text ?? "text-muted motion-safe:animate-spin [animation-duration:3s]",
          )}
          strokeWidth={2.25}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-serif text-[15px] leading-snug">{citation.rawText}</span>
          <span className="mt-0.5 block text-xs text-muted">
            {ui ? ui.label : "Checking"}
            {citation.page !== undefined ? `, matched on page ${citation.page}` : ""}
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={clsx(
            "mt-0.5 size-4 shrink-0 text-muted transition-transform",
            expanded && "rotate-180",
          )}
        />
      </button>
      {expanded ? (
        <div id={panelId} className="px-5 pt-1 pb-4 pl-12">
          <CheckList citation={citation} />
        </div>
      ) : null}
    </li>
  );
}

/**
 * The run's docket: one mark per step, colored by outcome. Drag to look back at any moment;
 * "Jump to live" returns to the present.
 */
function Timeline({
  marks,
  replay,
  currentLabel,
  done,
  onRestart,
}: {
  marks: (RunTick | undefined)[];
  replay: ReturnType<typeof useRunReplay>;
  currentLabel?: string;
  done: boolean;
  onRestart?: () => void;
}) {
  const allTicks = marks.length;
  return (
    <div className="border-t border-line bg-surface px-5 pt-3 pb-4">
      <div className="relative h-6">
        <div
          aria-hidden
          className="absolute inset-x-0 top-1/2 flex h-4 -translate-y-1/2 items-center"
        >
          {Array.from({ length: allTicks }, (_, i) => {
            const tick = marks[i];
            const arrived = i < replay.arrived;
            return (
              <span key={i} className="flex flex-1 justify-center">
                <span
                  className={clsx(
                    "w-[3px] rounded-full transition-[height,opacity] duration-200",
                    !arrived
                      ? "h-1.5 bg-line-strong"
                      : tick
                        ? TICK_TONE[tick.tone]
                        : "bg-line-strong",
                    arrived && (!tick || tick.tone === "neutral" ? "h-2" : "h-4"),
                    arrived && i >= replay.position && "opacity-25",
                  )}
                />
              </span>
            );
          })}
        </div>
        <label htmlFor="run-scrubber" className="sr-only">
          Step in this run
        </label>
        <input
          id="run-scrubber"
          type="range"
          min={0}
          max={Math.max(replay.arrived, 1)}
          value={replay.position}
          onChange={(e) => replay.scrubTo(Number(e.target.value))}
          aria-valuetext={currentLabel ?? "Start"}
          style={{ width: `${(Math.max(replay.arrived, 1) / Math.max(allTicks, 1)) * 100}%` }}
          className="absolute top-0 left-0 h-6 cursor-ew-resize appearance-none bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-moz-range-thumb]:h-6 [&::-moz-range-thumb]:w-0.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-text [&::-webkit-slider-thumb]:h-6 [&::-webkit-slider-thumb]:w-0.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-text"
        />
      </div>
      <div className="mt-2 flex min-h-8 items-center justify-between gap-3">
        <p className="min-w-0 truncate text-xs text-muted">
          {currentLabel ?? "Waiting for the first step"}
        </p>
        {!replay.following ? (
          <button
            type="button"
            onClick={replay.jumpToLive}
            className="h-8 shrink-0 rounded-full bg-surface px-3 text-[13px] font-medium text-accent-fg"
          >
            {done ? "Jump to end" : "Jump to live"}
          </button>
        ) : done && onRestart ? (
          <button
            type="button"
            onClick={onRestart}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-accent hover:bg-surface-2"
          >
            <RotateCcw aria-hidden className="size-3.5" />
            Replay
          </button>
        ) : null}
      </div>
    </div>
  );
}
