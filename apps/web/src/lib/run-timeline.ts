import { STEP_LABELS, type PipelineStep, type RunEvent, type RunView } from "@spector/core";
import type { RunPhase } from "./run-ui";

/**
 * What the run card and the Steps tab say about a check's progress: its steps with their outcomes and
 * durations, a wait on a source's request limit, the line about what is happening now, and the run's time.
 * Pure and browser-safe: everything comes from the run's events, nothing is guessed. A number the events
 * don't give is left out.
 */

export type StepState = "done" | "running" | "waiting" | "not_started" | "unfinished";

export interface TimelineStep {
  /** A pipeline step, or "check" / "treatment" for the stages the cite check runs without step events. */
  id: PipelineStep | "check" | "treatment";
  label: string;
  state: StepState;
  /** One line on how it went, e.g. "11 citations found". Absent when the events don't say. */
  outcome?: string;
  durationMs?: number;
}

/** The run is waiting for a source's request limit to clear: it asks again at `until` (ISO-8601). */
export interface SourceWait {
  until: string;
  citations: number;
}

export interface RunTimeline {
  steps: TimelineStep[];
  wait: SourceWait | null;
  /** What is happening now, in plain words; null when the run is over or nothing is going. */
  activity: string | null;
}

/** The stages every cite check reports, in order, shown as not started until they start. */
const CITE_CHECK_STEPS: readonly PipelineStep[] = ["read_document", "find_citations", "look_up"];

export const CHECK_STEP_LABEL = STEP_LABELS.verify;
export const TREATMENT_STEP_LABEL = "Looking up overruled or questioned cases";

const ACTIVITY: Partial<Record<TimelineStep["id"], string>> = {
  read_document: "Reading the document",
  find_citations: "Finding citations",
  look_up: "Looking up each case in the sources",
  verify: "Reading the cited cases",
  check: "Reading the cited cases",
  treatment: "Looking for signs a case was overruled or questioned",
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const ms = (iso: string) => new Date(iso).getTime();

/** "9:18 PM", in the reader's own time zone. */
export function localTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** "Waiting for a source's request limit to clear. Trying again at 9:18 PM. 2 citations left." */
export function waitText(wait: SourceWait): string {
  return `Waiting for a source's request limit to clear. Trying again at ${localTime(wait.until)}. ${plural(wait.citations, "citation", "citations")} left.`;
}

/** The current wait, or null: a wait is over as soon as any later event arrives. */
export function currentWait(events: readonly RunEvent[]): SourceWait | null {
  const last = events.reduce<RunEvent | undefined>((a, e) => (!a || e.seq > a.seq ? e : a), undefined);
  return last?.type === "source_waiting" ? { until: last.until, citations: last.citations } : null;
}

export function buildTimeline(events: readonly RunEvent[], view: RunView, phase: RunPhase): RunTimeline {
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  const over = phase === "done" || phase === "incomplete";
  const wait = over ? null : currentWait(sorted);
  const total = view.citations.length;

  // Event steps, in the order they started.
  const started = new Map<PipelineStep, { at: string; endAt?: string; durationMs?: number }>();
  for (const e of sorted) {
    if (e.type === "step_started" && !started.has(e.step)) started.set(e.step, { at: e.at });
    else if (e.type === "step_completed") {
      const s = started.get(e.step) ?? { at: e.at };
      started.set(e.step, { ...s, endAt: e.at, durationMs: e.durationMs });
    }
  }

  let steps: TimelineStep[] = [];
  for (const [step, s] of started) {
    const done = s.endAt !== undefined;
    steps.push({
      id: step,
      label: STEP_LABELS[step],
      state: done ? "done" : over ? "unfinished" : "running",
      outcome: done ? eventStepOutcome(step, sorted, view) : undefined,
      durationMs: s.durationMs,
    });
  }

  // A cite check: its stages are known before they start, and its checking and overruled-or-questioned
  // stages report no step events of their own. A run with a `verify` step reports its checking itself.
  const citeCheck = !started.has("verify") && (started.size === 0 ? !over : CITE_CHECK_STEPS.some((s) => started.has(s)));
  if (citeCheck) {
    // The known stages first, in their order, then any other step the events report.
    const known = CITE_CHECK_STEPS.flatMap((id): TimelineStep[] => {
      const row = steps.find((s) => s.id === id);
      return row ? [row] : over ? [] : [{ id, label: STEP_LABELS[id], state: "not_started" }];
    });
    steps = [...known, ...steps.filter((s) => !CITE_CHECK_STEPS.includes(s.id as PipelineStep))];
    const lookedUp = started.get("look_up")?.endAt;
    // A wait written before the look-up's own events is the look-up asking again, not the
    // overruled-or-questioned stage. By seq, not time: a kept earlier attempt carries its own, earlier, times.
    const lookedUpSeq = sorted.find((e) => e.type === "step_completed" && e.step === "look_up")?.seq;
    const firstWait = sorted.find((e) => e.type === "source_waiting" && lookedUpSeq !== undefined && e.seq > lookedUpSeq);
    const badges = sorted.flatMap((e) => (e.type === "badge_assigned" ? [{ at: e.at, id: e.citationId }] : []));
    const lastBadgeAt = badges.at(-1)?.at;
    const allBadged = total > 0 && view.counts.pending === 0;

    if (lookedUp) {
      // Checking ends where the overruled-or-questioned stage begins, else when every citation has its result.
      const endAt = firstWait?.at ?? (allBadged ? lastBadgeAt : undefined);
      const checkedBy = (at: string | undefined) =>
        at ? new Set(badges.filter((b) => ms(b.at) <= ms(at)).map((b) => b.id)).size : total - view.counts.pending;
      const checked = Math.min(total, checkedBy(endAt));
      steps.push({
        id: "check",
        label: CHECK_STEP_LABEL,
        state: endAt ? "done" : over ? "unfinished" : "running",
        outcome: total > 0 ? `${checked} of ${plural(total, "citation", "citations")} checked` : undefined,
        durationMs: endAt ? Math.max(0, ms(endAt) - ms(lookedUp)) : undefined,
      });
    } else if (!over) {
      steps.push({ id: "check", label: CHECK_STEP_LABEL, state: "not_started" });
    }

    if (firstWait) {
      const done = allBadged;
      steps.push({
        id: "treatment",
        label: TREATMENT_STEP_LABEL,
        state: wait ? "waiting" : done ? "done" : over ? "unfinished" : "running",
        outcome: wait ? `Trying again at ${localTime(wait.until)}. ${plural(wait.citations, "citation", "citations")} left.` : undefined,
        durationMs: done && lastBadgeAt ? Math.max(0, ms(lastBadgeAt) - ms(firstWait.at)) : undefined,
      });
    }
  }

  const running = steps.find((s) => s.state === "running");
  const activity = over ? null : wait ? waitText(wait) : running ? (ACTIVITY[running.id] ?? running.label) : null;
  return { steps, wait, activity };
}

function eventStepOutcome(step: PipelineStep, events: readonly RunEvent[], view: RunView): string | undefined {
  if (step === "find_citations") return plural(view.citations.length, "citation found", "citations found");
  if (step !== "look_up") return undefined;
  // The citations looked up: those without a result when the look-up started (the rest were settled earlier).
  const startIdx = events.findIndex((e) => e.type === "step_started" && e.step === "look_up");
  const endIdx = events.findIndex((e) => e.type === "step_completed" && e.step === "look_up");
  if (startIdx < 0 || endIdx < 0) return undefined;
  // The look-up's `source_opened` events follow its step_completed: wait for the first event after them.
  const after = events.slice(endIdx + 1);
  const settledAt = after.findIndex((e) => e.type !== "source_opened");
  if (settledAt < 0 && view.status === "running") return undefined;
  const extracted = events.flatMap((e) => (e.type === "citation_extracted" ? [e.citationId] : []));
  const badgedBefore = new Set(
    events.slice(0, startIdx).flatMap((e) => (e.type === "badge_assigned" ? [e.citationId] : [])),
  );
  const looked = new Set(extracted.filter((id) => !badgedBefore.has(id)));
  if (looked.size === 0) return undefined;
  const opened = (settledAt < 0 ? after : after.slice(0, settledAt)).flatMap((e) =>
    e.type === "source_opened" && e.citationId && looked.has(e.citationId) ? [e.citationId] : [],
  );
  const found = new Set(opened).size;
  const missing = looked.size - found;
  return missing > 0 ? `${found} found in the sources, ${missing} not found` : `${found} found in the sources`;
}

/** Steps done out of all the run has, e.g. "3 of 5 done". */
export function stepsSummary(steps: readonly TimelineStep[]): string {
  return `${steps.filter((s) => s.state === "done").length} of ${steps.length} done`;
}

// ---------------------------------------------------------------------------------------------
// Time

/** When the run started, from its first event. */
export function runStartedAt(events: readonly RunEvent[]): number | null {
  const first = events.find((e) => e.type === "run_started") ?? events[0];
  return first ? ms(first.at) : null;
}

/** How long the run took, once it is over: its own duration when it finished, else to its last event. */
export function runTotalMs(events: readonly RunEvent[], view: RunView): number | null {
  if (view.status === "done" && view.durationMs !== undefined) return view.durationMs;
  const start = runStartedAt(events);
  const last = events.at(-1);
  return start === null || !last ? null : Math.max(0, ms(last.at) - start);
}

/** "0:42", "10:44", "1:02:05": a running clock. */
export function clockText(totalMs: number): string {
  const s = Math.max(0, Math.floor(totalMs / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** "under 1s", "43s", "10m 44s", "1h 02m". */
export function durationText(totalMs: number): string {
  if (totalMs < 1000) return "under 1s";
  const s = Math.round(totalMs / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}
