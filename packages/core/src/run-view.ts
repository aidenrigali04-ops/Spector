import { statusWord, type Badge, type StatusWord } from "./badge";
import { CHECK_KINDS, type CheckKind, type CheckOutcome } from "./checks";
import type { PipelineStep, RunEvent } from "./events";
import type { AuthorityKind } from "./legal";
import type { RunMode } from "./modes";
import type { TreatmentStatus } from "./treatment";

/**
 * Folds a run's RunEvents into what the live panel shows (UI-PLAN.md §7).
 * Pure and deterministic, so the same function drives the live view, the replay scrubber
 * (fold a prefix of the log) and server-side reports.
 */

export const CHECK_LABELS: Readonly<Record<CheckKind, string>> = {
  existence: "Case exists",
  metadata: "Name, court and year",
  pin_cite: "Pin cite",
  quote_fidelity: "Quote matches",
  proposition_support: "Supports the point",
  treatment: "Treatment",
};

export const STEP_LABELS: Readonly<Record<PipelineStep, string>> = {
  read_document: "Reading the document",
  find_citations: "Finding citations",
  look_up: "Looking up cases",
  route: "Reading the request",
  premise_check: "Checking the question's premise",
  plan: "Planning",
  research: "Researching",
  compose: "Writing",
  verify: "Checking citations",
  opposing_counsel: "Testing the argument",
  calibrate: "Calibrating confidence",
};

export interface CheckView {
  outcome: CheckOutcome;
  reason: string;
  /** The source text the check compared against, when there is one. */
  evidenceText?: string;
  /** The text as the document quoted it (quote checks). */
  quotedText?: string;
  /** Treatment checks: the structured status. */
  treatment?: TreatmentStatus;
}

export interface CitationView {
  id: string;
  rawText: string;
  /** What the document cites this authority for. */
  proposition?: string;
  /** Text the document quotes from this authority. */
  quotedText?: string;
  authorityKind?: AuthorityKind;
  sourceLabel?: string;
  page?: number;
  checks: Partial<Record<CheckKind, CheckView>>;
  /** Set only once the engine assigns it. Until then the citation is still being checked. */
  badge?: Badge;
}

export type TickTone = Badge | "neutral";

export interface RunTick {
  seq: number;
  label: string;
  tone: TickTone;
  citationId?: string;
}

export type RunStatus = "idle" | "running" | "done" | "failed" | "stopped";

export interface RunView {
  status: RunStatus;
  task?: string;
  /** The depth this run was started with, when its log says (older logs do not). */
  mode?: RunMode;
  currentStep?: PipelineStep;
  durationMs?: number;
  error?: string;
  /** In the order they were found. */
  citations: CitationView[];
  counts: Record<Badge | "pending", number>;
  ticks: RunTick[];
}

const OUTCOME_TONE: Record<CheckOutcome, TickTone> = {
  pass: "verified",
  not_applicable: "neutral",
  warn: "caution",
  uncertain: "caution",
  fail: "unverified",
  out_of_coverage: "out_of_coverage",
};

const OUTCOME_WORD: Record<CheckOutcome, string> = {
  pass: "passed",
  not_applicable: "not applicable",
  warn: "needs a look",
  uncertain: "uncertain",
  fail: "failed",
  out_of_coverage: "unchecked",
};

export function emptyRunView(): RunView {
  return {
    status: "idle",
    citations: [],
    counts: { verified: 0, caution: 0, unverified: 0, out_of_coverage: 0, pending: 0 },
    ticks: [],
  };
}

export function reduceRun(events: readonly RunEvent[]): RunView {
  const view = emptyRunView();
  const byId = new Map<string, CitationView>();
  const short = (id: string) => byId.get(id)?.rawText ?? id;

  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    switch (e.type) {
      case "run_started":
        view.status = "running";
        view.task = e.task;
        if (e.mode !== undefined) view.mode = e.mode;
        view.ticks.push({ seq: e.seq, label: "Started", tone: "neutral" });
        break;
      case "step_started":
        view.currentStep = e.step;
        view.ticks.push({ seq: e.seq, label: STEP_LABELS[e.step], tone: "neutral" });
        break;
      case "step_completed":
        if (view.currentStep === e.step) view.currentStep = undefined;
        break;
      case "citation_extracted": {
        const c: CitationView = { id: e.citationId, rawText: e.rawText, checks: {} };
        if (e.proposition !== undefined) c.proposition = e.proposition;
        if (e.quotedText !== undefined) c.quotedText = e.quotedText;
        if (e.authorityKind !== undefined) c.authorityKind = e.authorityKind;
        byId.set(c.id, c);
        view.citations.push(c);
        view.ticks.push({ seq: e.seq, label: `Found ${e.rawText}`, tone: "neutral", citationId: c.id });
        break;
      }
      case "source_opened": {
        const c = e.citationId ? byId.get(e.citationId) : undefined;
        if (c) c.sourceLabel = e.sourceLabel;
        view.ticks.push({ seq: e.seq, label: `Opened ${e.sourceLabel}`, tone: "neutral", citationId: e.citationId });
        break;
      }
      case "passage_matched": {
        const c = byId.get(e.citationId);
        if (c && e.page !== undefined) c.page = e.page;
        view.ticks.push({
          seq: e.seq,
          label: e.page !== undefined ? `Matched passage on page ${e.page}` : "Matched passage",
          tone: "neutral",
          citationId: e.citationId,
        });
        break;
      }
      case "check_completed": {
        const c = byId.get(e.citationId);
        if (c) {
          c.checks[e.kind] = {
            outcome: e.outcome,
            reason: e.reason,
            evidenceText: e.evidenceText,
            quotedText: e.quotedText,
            ...(e.treatment ? { treatment: e.treatment } : {}),
          };
        }
        view.ticks.push({
          seq: e.seq,
          label: `${short(e.citationId)}: ${CHECK_LABELS[e.kind].toLowerCase()} ${OUTCOME_WORD[e.outcome]}`,
          tone: OUTCOME_TONE[e.outcome],
          citationId: e.citationId,
        });
        break;
      }
      case "badge_assigned": {
        const c = byId.get(e.citationId);
        if (c) c.badge = e.badge;
        view.ticks.push({ seq: e.seq, label: `${short(e.citationId)} finished`, tone: e.badge, citationId: e.citationId });
        break;
      }
      case "claim_repaired":
        view.ticks.push({ seq: e.seq, label: "Rewrote a claim to match its source", tone: "caution" });
        break;
      case "claim_removed":
        view.ticks.push({ seq: e.seq, label: "Removed a claim the sources don't support", tone: "caution" });
        break;
      case "run_completed":
        view.status = "done";
        view.durationMs = e.durationMs;
        view.currentStep = undefined;
        view.ticks.push({ seq: e.seq, label: "Finished", tone: "neutral" });
        break;
      case "run_failed":
        view.status = "failed";
        view.error = e.error;
        view.currentStep = undefined;
        view.ticks.push({ seq: e.seq, label: "Stopped", tone: "unverified" });
        break;
      case "run_stopped":
        view.status = "stopped";
        view.currentStep = undefined;
        view.ticks.push({ seq: e.seq, label: "Stopped", tone: "neutral" });
        break;
    }
  }

  for (const c of view.citations) view.counts[c.badge ?? "pending"] += 1;
  return view;
}

/** Display order: problems first, then what needs a look, then unchecked, then verified. */
const ORDER: Record<Badge | "pending", number> = {
  unverified: 0,
  caution: 1,
  out_of_coverage: 2,
  pending: 3,
  verified: 4,
};

export function sortCitationsForReview(citations: readonly CitationView[]): CitationView[] {
  return [...citations].sort((a, b) => ORDER[a.badge ?? "pending"] - ORDER[b.badge ?? "pending"]);
}

/** Found order while the run is going (rows must not jump), problems first once it has finished. */
export function displayCitations(view: RunView): CitationView[] {
  return view.status === "done" || view.status === "failed" || view.status === "stopped"
    ? sortCitationsForReview(view.citations) : view.citations;
}

/** Higher = worse. Used to pick the check whose reason a collapsed row shows. */
const OUTCOME_SEVERITY: Record<CheckOutcome, number> = {
  pass: 0,
  not_applicable: 0,
  out_of_coverage: 1,
  warn: 2,
  uncertain: 2,
  fail: 3,
};

/**
 * Grey, but everything Spector could check passed: the case exists, its name, court and year match,
 * and the cited point is supported. Nothing failed or is in doubt; one check is just outside coverage.
 */
export function isPartlyVerified(c: CitationView): boolean {
  if (c.badge !== "out_of_coverage") return false;
  const passed = (kind: CheckKind) => c.checks[kind]?.outcome === "pass";
  if (!passed("existence") || !passed("metadata") || !passed("proposition_support")) return false;
  return !CHECK_KINDS.some((kind) => {
    const outcome = c.checks[kind]?.outcome;
    return outcome === "fail" || outcome === "warn" || outcome === "uncertain";
  });
}

/** The one-line reason a collapsed row shows: the worst check's reason. Null when there is nothing to explain. */
export function decidingReason(c: CitationView): string | null {
  if (c.badge === undefined || c.badge === "verified") return null;

  let worst: { kind: CheckKind; severity: number; reason: string } | undefined;
  for (const kind of CHECK_KINDS) {
    const check = c.checks[kind];
    if (!check) continue;
    const severity = OUTCOME_SEVERITY[check.outcome];
    if (severity > 0 && (!worst || severity > worst.severity)) worst = { kind, severity, reason: check.reason };
  }

  if (isPartlyVerified(c)) {
    // Name only what actually passed: a citation with no quote never claims the quote was verified.
    const verified = c.checks.quote_fidelity?.outcome === "pass" ? "Case, quote and support verified." : "Case and support verified.";
    const uncovered = c.checks.treatment?.outcome === "out_of_coverage" ? "treatment" : worst?.kind;
    const why = uncovered ? c.checks[uncovered]?.reason : undefined;
    return why ? `${verified} ${why}` : verified;
  }
  return worst?.reason ?? null;
}

/** The status word of one citation: its badge, split by whether the existence check failed. Null until it has a badge. */
export function citationStatusWord(c: CitationView): StatusWord | null {
  if (c.badge === undefined) return null;
  const failed = CHECK_KINDS.filter((kind) => c.checks[kind]?.outcome === "fail");
  return statusWord(c.badge, failed);
}
