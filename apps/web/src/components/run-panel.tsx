"use client";

import {
  decidingReason,
  displayCitations,
  reduceRun,
  STEP_LABELS,
  type Badge,
  type CitationView,
  type RunEvent,
  type RunTick,
} from "@spector/core";
import { clsx } from "clsx";
import {
  ChevronDown,
  CircleDashed,
  CircleMinus,
  PlayCircle,
  Radio,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  isIncomplete,
  pinCites,
  rowKind,
  ROW_LABELS,
  runProblem,
  runStatusText,
  verifiedAsOf,
  type LiveState,
  type RowKind,
  type RunProblem,
  type RunSource,
} from "@/lib/run-ui";
import { useRunReplay } from "@/lib/use-run-replay";
import { CheckList } from "./check-list";
import { BADGE_UI } from "./trust-badge";

const FILTER_ORDER: Badge[] = ["unverified", "caution", "out_of_coverage", "verified"];

const TICK_TONE: Record<RunTick["tone"], string> = {
  verified: "bg-trust-verified",
  caution: "bg-trust-caution",
  unverified: "bg-trust-unverified",
  out_of_coverage: "bg-trust-grey",
  neutral: "bg-border",
};

/** Icon, word and tone for each way a row can read. Never color alone: the word is always shown. */
export const ROW_UI: Record<RowKind, { Icon: LucideIcon; label: string; text: string; spin?: boolean }> = {
  verified: { Icon: BADGE_UI.verified.Icon, label: BADGE_UI.verified.label, text: BADGE_UI.verified.text },
  caution: { Icon: BADGE_UI.caution.Icon, label: BADGE_UI.caution.label, text: BADGE_UI.caution.text },
  unverified: { Icon: BADGE_UI.unverified.Icon, label: BADGE_UI.unverified.label, text: BADGE_UI.unverified.text },
  out_of_coverage: {
    Icon: BADGE_UI.out_of_coverage.Icon,
    label: BADGE_UI.out_of_coverage.label,
    text: BADGE_UI.out_of_coverage.text,
  },
  partly_verified: { Icon: BADGE_UI.out_of_coverage.Icon, label: ROW_LABELS.partly_verified, text: "text-trust-grey" },
  not_checked: { Icon: CircleMinus, label: ROW_LABELS.not_checked, text: "text-muted" },
  pending: { Icon: CircleDashed, label: ROW_LABELS.pending, text: "text-muted", spin: true },
  unfinished: { Icon: CircleDashed, label: ROW_LABELS.unfinished, text: "text-muted" },
};

/** Ask the panel to show one citation: expanded, scrolled into view and focused. A new `nonce` asks again. */
export interface PanelFocus {
  id: string;
  nonce: number;
}

/**
 * The Manus-style live panel for one verification run (UI-PLAN.md §7): status, citations with their
 * checks, and the step timeline you can scrub back through.
 *
 * `source: "sample"` plays a recording and always reads "Sample". `source: "live"` shows a real run's
 * events as the stream delivers them (`live` is the stream's state): rows keep the order they were found
 * until the run has finished, then problems sort to the top.
 */
export function RunPanel({
  events,
  source = "sample",
  live,
  focus,
  onRestart,
  onProblemAction,
  retryUnavailable,
}: {
  events: readonly RunEvent[];
  source?: RunSource;
  live?: LiveState;
  focus?: PanelFocus | null;
  /** Sample only: play the recording again. */
  onRestart?: () => void;
  /** Live only: Retry on a run that can't go on. */
  onProblemAction?: (action: RunProblem["action"]) => void;
  /** Shown instead of Retry when the run can't be started again (an upload lost on refresh). */
  retryUnavailable?: string;
}) {
  const isLive = source === "live";
  const replay = useRunReplay(events, { live: isLive });
  const shown = useMemo(() => events.slice(0, replay.position), [events, replay.position]);
  const view = useMemo(() => reduceRun(shown), [shown]);
  const full = useMemo(() => reduceRun(events), [events]);
  const pins = useMemo(() => pinCites(events), [events]);
  // One timeline mark per event, keyed by position in the log (some events have no tick).
  const marks = useMemo(() => {
    const bySeq = new Map(full.ticks.map((t) => [t.seq, t]));
    return events.map((e) => bySeq.get(e.seq));
  }, [events, full]);
  const [filter, setFilter] = useState<Badge | "all">("all");
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  // A new focus request: show every row and open the asked-for one (adjusted while rendering, not in an effect).
  const [seenFocus, setSeenFocus] = useState<number | undefined>(undefined);
  if (focus && focus.nonce !== seenFocus) {
    setSeenFocus(focus.nonce);
    setFilter("all");
    setToggled((t) => ({ ...t, [focus.id]: true }));
  }
  useEffect(() => {
    if (!focus) return;
    const row = document.getElementById(`citation-row-${focus.id}`);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
    row?.focus({ preventScroll: true });
  }, [focus]);

  const liveState: LiveState = live ?? { connection: "open", ended: null };
  const settled = isLive && replay.following && isIncomplete(full, liveState);
  const problem = isLive ? runProblem(full, liveState) : null;

  const rows = displayCitations(view).filter((c) => filter === "all" || c.badge === filter);
  const firstProblem = view.status === "done" ? rows.find((c) => c.badge === "unverified")?.id : undefined;
  const isExpanded = (c: CitationView) => toggled[c.id] ?? c.id === firstProblem;

  const status = runStatusText(full, source, liveState);
  const checked = view.citations.length - view.counts.pending;
  const current = view.ticks.at(-1);
  const running = isLive && full.status !== "done" && full.status !== "failed" && liveState.connection !== "closed";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pt-1 pb-3 text-sm">
        <span className="font-medium">{view.task ?? "Verification"}</span>
        {!isLive ? (
          <span className="inline-flex items-center gap-2 text-muted">
            <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-text">
              <PlayCircle aria-hidden className="size-3.5" />
              {status}
            </span>
            Recorded run, not a live check
          </span>
        ) : !replay.following ? (
          <span className="text-muted">Replay</span>
        ) : (
          <StatusLine text={status} running={running} reconnecting={liveState.connection === "error"} problem={settled} />
        )}
        <p className="sr-only" aria-live="polite">
          {isLive ? status : view.citations.length > 0 ? `${checked} of ${view.citations.length} citations checked` : ""}
        </p>
      </div>

      {problem ? (
        <div role="status" className="mx-5 mb-3 rounded-[12px] border border-border bg-surface-2 px-4 py-3 text-sm">
          <p className="font-medium">{problem.title}</p>
          <p className="mt-0.5 text-muted">{problem.detail}</p>
          {onProblemAction && !(problem.action === "restart" && retryUnavailable) ? (
            <button
              type="button"
              onClick={() => onProblemAction(problem.action)}
              className="mt-2 inline-flex h-11 items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-medium text-accent-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <RotateCcw aria-hidden className="size-4" />
              Retry
            </button>
          ) : retryUnavailable ? (
            <p className="mt-1 text-muted">{retryUnavailable}</p>
          ) : null}
        </div>
      ) : null}

      {view.citations.length > 0 ? (
        <div role="group" aria-label="Show citations" className="flex flex-wrap gap-2 px-5 pb-3">
          <FilterPill active={filter === "all"} onClick={() => setFilter("all")}>
            All {view.citations.length}
          </FilterPill>
          {FILTER_ORDER.filter((b) => view.counts[b] > 0).map((b) => {
            const { Icon, label, text } = BADGE_UI[b];
            return (
              <FilterPill key={b} active={filter === b} onClick={() => setFilter(filter === b ? "all" : b)}>
                <Icon aria-hidden className={clsx("size-3.5", text)} strokeWidth={2.25} />
                {view.counts[b]} {label}
              </FilterPill>
            );
          })}
        </div>
      ) : null}

      <ol className="min-h-0 flex-1 overflow-y-auto border-t border-border">
        {view.citations.length === 0 ? (
          <li className="px-5 py-6 text-sm text-muted">
            {settled ? (
              "No citations were found before the check stopped."
            ) : (
              <span className="thinking-shimmer font-medium">
                {view.currentStep ? STEP_LABELS[view.currentStep] : "Starting"}…
              </span>
            )}
          </li>
        ) : null}
        {rows.map((c) => (
          <CitationRow
            key={c.id}
            citation={c}
            kind={rowKind(c, settled)}
            pinCite={pins.get(c.id)}
            expanded={isExpanded(c)}
            onToggle={() => setToggled((t) => ({ ...t, [c.id]: !isExpanded(c) }))}
          />
        ))}
      </ol>

      <Timeline
        marks={marks}
        replay={replay}
        currentLabel={current?.label}
        done={isLive ? full.status === "done" || full.status === "failed" : view.status === "done" || view.status === "failed"}
        onRestart={isLive ? undefined : onRestart}
      />
    </div>
  );
}

function StatusLine({
  text,
  running,
  reconnecting,
  problem,
}: {
  text: string;
  running: boolean;
  reconnecting: boolean;
  problem: boolean;
}) {
  if (reconnecting) {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted">
        <RefreshCw aria-hidden className="size-3.5 motion-safe:animate-spin [animation-duration:2s]" />
        {text}
      </span>
    );
  }
  if (problem) {
    return (
      <span className="inline-flex items-center gap-1.5 text-trust-caution">
        <TriangleAlert aria-hidden className="size-3.5" />
        {text}
      </span>
    );
  }
  if (running) {
    return (
      <span className="inline-flex items-center gap-1.5 text-accent">
        <Radio aria-hidden className="size-3.5 motion-safe:animate-pulse" />
        {text}
      </span>
    );
  }
  return <span className="text-muted">{text}</span>;
}

function FilterPill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={clsx(
        "touch-target inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        active ? "border-text bg-text text-bg" : "border-border bg-surface text-text hover:bg-surface-2",
      )}
    >
      {children}
    </button>
  );
}

function CitationRow({
  citation,
  kind,
  pinCite,
  expanded,
  onToggle,
}: {
  citation: CitationView;
  kind: RowKind;
  pinCite?: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const ui = ROW_UI[kind];
  const Icon = ui.Icon;
  const panelId = `citation-${citation.id}`;
  const asOf = verifiedAsOf(citation);
  const reason = decidingReason(citation);
  return (
    <li className="border-b border-border last:border-b-0">
      <button
        id={`citation-row-${citation.id}`}
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className="flex min-h-11 w-full items-start gap-3 px-5 py-3 text-left hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      >
        <Icon
          aria-hidden
          className={clsx("mt-0.5 size-4 shrink-0", ui.text, ui.spin && "motion-safe:animate-spin [animation-duration:3s]")}
          strokeWidth={2.25}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-serif text-[15px] leading-snug break-words">{citation.rawText}</span>
          <span className="mt-0.5 block text-xs text-muted">
            <span className={clsx("font-medium", kind === "pending" || kind === "unfinished" ? "text-muted" : ui.text)}>
              {ui.label}
            </span>
            {asOf ? ` · as of ${asOf}` : ""}
            {citation.page !== undefined ? `, matched on page ${citation.page}` : ""}
          </span>
          {reason && !expanded ? <span className="mt-1 line-clamp-2 block text-[13px] text-muted">{reason}</span> : null}
        </span>
        <ChevronDown
          aria-hidden
          className={clsx("mt-0.5 size-4 shrink-0 text-muted transition-transform", expanded && "rotate-180")}
        />
      </button>
      {expanded ? (
        <div id={panelId} className="px-5 pt-1 pb-4 pl-12">
          <CitationContext citation={citation} pinCite={pinCite} />
          <CheckList citation={citation} />
        </div>
      ) : null}
    </li>
  );
}

/** What the document said about this authority: the point it's cited for, its quotation and pin cite. */
function CitationContext({ citation, pinCite }: { citation: CitationView; pinCite?: string }) {
  if (!citation.proposition && !citation.quotedText && !pinCite) return null;
  return (
    <dl className="mb-3 flex flex-col gap-2 text-sm">
      {citation.proposition ? (
        <div>
          <dt className="text-xs text-muted">Cited for</dt>
          <dd>{citation.proposition}</dd>
        </div>
      ) : null}
      {citation.quotedText ? (
        <div>
          <dt className="text-xs text-muted">Quoted</dt>
          <dd className="font-serif text-[15px] leading-relaxed">&ldquo;{citation.quotedText}&rdquo;</dd>
        </div>
      ) : null}
      {pinCite ? (
        <div>
          <dt className="text-xs text-muted">Pin cite</dt>
          <dd>{pinCite}</dd>
        </div>
      ) : null}
    </dl>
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
    <div className="border-t border-border bg-surface px-5 pt-3 pb-4">
      <div className="relative h-6">
        <div aria-hidden className="absolute inset-x-0 top-1/2 flex h-4 -translate-y-1/2 items-center">
          {Array.from({ length: allTicks }, (_, i) => {
            const tick = marks[i];
            const arrived = i < replay.arrived;
            return (
              <span key={i} className="flex flex-1 justify-center">
                <span
                  className={clsx(
                    "w-[3px] rounded-full transition-[height,opacity] duration-200",
                    !arrived ? "h-1.5 bg-border" : tick ? TICK_TONE[tick.tone] : "bg-border",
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
        <p className="min-w-0 truncate text-xs text-muted">{currentLabel ?? "Waiting for the first step"}</p>
        {!replay.following ? (
          <button
            type="button"
            onClick={replay.jumpToLive}
            className="touch-target h-8 shrink-0 rounded-full bg-accent px-3 text-[13px] font-medium text-accent-fg"
          >
            {done ? "Jump to end" : "Jump to live"}
          </button>
        ) : done && onRestart ? (
          <button
            type="button"
            onClick={onRestart}
            className="touch-target inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-accent hover:bg-surface-2"
          >
            <RotateCcw aria-hidden className="size-3.5" />
            Replay
          </button>
        ) : null}
      </div>
    </div>
  );
}
