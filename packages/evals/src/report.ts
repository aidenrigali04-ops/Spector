import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  badgeTable,
  evaluateGates,
  fabricatedShownGreen,
  GATES,
  reportedMeasures,
  type CiteCheckOutcome,
  type GateResult,
  type ReportedResult,
  type RunMode,
} from "./metrics";

/**
 * While false, `pnpm evals` fails only on a fabricated citation shown green, a dataset error, a case that
 * could not be run, or a regression against the stored report. Milestone 4 flips it to true: then a gate
 * that failed or is not yet measured fails the run too ("awaiting live run" and "provisional" never do).
 */
export const ENFORCE_GATES = false;

export const REPORTS_DIR = fileURLToPath(new URL("../reports/", import.meta.url));

export interface GateReport {
  generatedAt: string;
  mode: RunMode;
  enforceGates: boolean;
  gates: GateResult[];
  reported: ReportedResult[];
  /** Every fabricated case shown green (counted or not). Must be empty. */
  fabricatedShownGreen: string[];
  /** Cases the pipeline could not run. */
  errors: Array<{ caseId: string; error: string }>;
  datasetErrors: string[];
  badges: ReturnType<typeof badgeTable>;
  totals: { cases: number; counted: number; provisional: number; notCounted: number };
  /**
   * Positive control (fixture mode): cases whose treatment responses are recorded, so the green path is
   * reachable. Real controls must reach green (at least `required`); fabricated controls never may. Null
   * when no control case was in the run (a partial run).
   */
  positiveControl: PositiveControl | null;
  /** Live: sample cases with no scored result (an outage, an error); absent when there are none. */
  notScored?: Array<{ caseId: string; reason: string; counted: boolean }>;
  /** Set when a live run stopped before every case ran (its spend cap). */
  stoppedEarly?: string;
  /**
   * Harness errors about the positive control on a full run: its file missing or unreadable, a listed case
   * not in the datasets, or fewer control cases run than listed. Any one fails the run.
   */
  controlErrors: string[];
  /**
   * Every gate move accepted with `--accept-baseline`, dated ("YYYY-MM-DD: ..."), carried forward from the
   * stored report so the record is never lost.
   */
  acceptedBaseline: string[];
}

export interface PositiveControl {
  real: { cases: number; verified: number; required: number; notVerified: string[] };
  fabricated: { cases: number; verified: number; verifiedIds: string[] };
}

/** At least this many of the real control cases must come out green. */
export const CONTROL_REAL_REQUIRED = 8;

export interface ControlIds {
  real: string[];
  fabricated: string[];
}

/** Reads the positive-control file. Missing, unreadable or malformed is an error, never "no control". */
export function loadControlIds(file: string): { ids: ControlIds | null; error?: string } {
  if (!existsSync(file)) return { ids: null, error: `${file} is missing` };
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<ControlIds>;
    const list = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string");
    if (!list(raw.real) || !list(raw.fabricated) || raw.real!.length === 0) {
      return { ids: null, error: `${file} does not list real and fabricated control case ids` };
    }
    return { ids: { real: raw.real!, fabricated: raw.fabricated! } };
  } catch (err) {
    return { ids: null, error: `${file} could not be read (${err instanceof Error ? err.message : String(err)})` };
  }
}

/**
 * Harness errors for a full, unfiltered run: the green gate is only meaningful while every listed control
 * case exists and ran. (A filtered run is not checked: it may leave the control out on purpose.)
 */
export function controlHarnessErrors(params: {
  loaded: { ids: ControlIds | null; error?: string };
  datasetIds: ReadonlySet<string>;
  outcomes: readonly CiteCheckOutcome[];
}): string[] {
  const { loaded, datasetIds, outcomes } = params;
  if (!loaded.ids) return [`Harness error: positive control unavailable: ${loaded.error ?? "no control file"}`];
  const listed = [...loaded.ids.real, ...loaded.ids.fabricated];
  const errors: string[] = [];
  const unknown = listed.filter((id) => !datasetIds.has(id));
  if (unknown.length > 0) errors.push(`Harness error: positive-control case(s) not in the datasets: ${unknown.join(", ")}`);
  const ran = new Set(outcomes.map((o) => o.caseId));
  const notRun = listed.filter((id) => datasetIds.has(id) && !ran.has(id));
  if (notRun.length > 0 || ran.size === 0) {
    const count = listed.filter((id) => ran.has(id)).length;
    errors.push(`Harness error: ${count} of ${listed.length} positive-control cases ran${notRun.length ? ` (not run: ${notRun.join(", ")})` : ""}`);
  }
  return errors;
}

export function positiveControl(outcomes: readonly CiteCheckOutcome[], ids: ControlIds | null): PositiveControl | null {
  if (!ids) return null;
  const real = outcomes.filter((o) => ids.real.includes(o.caseId));
  const fabricated = outcomes.filter((o) => ids.fabricated.includes(o.caseId));
  if (real.length === 0 && fabricated.length === 0) return null;
  const green = (o: CiteCheckOutcome) => o.actualBadge === "verified";
  return {
    real: {
      cases: real.length,
      verified: real.filter(green).length,
      required: Math.min(CONTROL_REAL_REQUIRED, real.length),
      notVerified: real.filter((o) => !green(o)).map((o) => o.caseId),
    },
    fabricated: {
      cases: fabricated.length,
      verified: fabricated.filter(green).length,
      verifiedIds: fabricated.filter(green).map((o) => o.caseId),
    },
  };
}

export function buildReport(params: {
  outcomes: readonly CiteCheckOutcome[];
  mode: RunMode;
  generatedAt: string;
  datasetErrors?: string[];
  enforceGates?: boolean;
  control?: ControlIds | null;
  stoppedEarly?: string;
  controlErrors?: string[];
  notScored?: Array<{ caseId: string; reason: string; counted: boolean }>;
}): GateReport {
  const { outcomes } = params;
  const counted = outcomes.filter((o) => o.counted).length;
  const provisional = outcomes.filter((o) => o.provisional).length;
  return {
    generatedAt: params.generatedAt,
    mode: params.mode,
    enforceGates: params.enforceGates ?? ENFORCE_GATES,
    gates: evaluateGates(outcomes, params.mode),
    reported: reportedMeasures(outcomes),
    fabricatedShownGreen: fabricatedShownGreen(outcomes),
    errors: outcomes.filter((o) => o.error).map((o) => ({ caseId: o.caseId, error: o.error! })),
    datasetErrors: params.datasetErrors ?? [],
    badges: badgeTable(outcomes),
    totals: { cases: outcomes.length, counted, provisional, notCounted: outcomes.length - counted - provisional },
    positiveControl: positiveControl(outcomes, params.control ?? null),
    ...(params.stoppedEarly ? { stoppedEarly: params.stoppedEarly } : {}),
    ...(params.notScored && params.notScored.length > 0 ? { notScored: params.notScored } : {}),
    controlErrors: params.controlErrors ?? [],
    acceptedBaseline: [],
  };
}

const EPSILON = 1e-9;

/** One thing that got worse since the stored report. */
export interface Regression {
  text: string;
  /**
   * Whether `--accept-baseline` may accept it (ruling R40). Never: a drop in fabricated or misquote recall
   * over the same counted cases (the engine got worse on the same data), or the positive control vanishing.
   */
  acceptable: boolean;
}

/** Gates whose drop over an unchanged set of counted cases can never be accepted as a new baseline. */
const NEVER_ACCEPT_DROP = new Set(["fabricatedRecall", "misquoteRecall"]);

/**
 * What got worse since the stored report (same mode only):
 * - a gate value moved the wrong way by more than one case (the rate difference times the cases now);
 * - a gate that was measured is no longer measured;
 * - a gate is measured over fewer counted cases than before;
 * - the positive control was in the stored report and is not in this one.
 */
export function regressionList(current: GateReport, previous: GateReport | null): Regression[] {
  if (!previous || previous.mode !== current.mode) return [];
  const out: Regression[] = [];
  for (const g of current.gates) {
    const before = previous.gates.find((p) => p.id === g.id);
    const def = GATES.find((d) => d.id === g.id)!;
    if (!before) continue;
    if (before.value !== null && g.value === null) {
      out.push({ text: `${g.label} is no longer measured (was ${show(def.measure, before.value)} over ${before.cases} cases)`, acceptable: true });
      continue;
    }
    if (g.cases < before.cases) out.push({ text: `${g.label} is measured over fewer cases: ${before.cases} → ${g.cases}`, acceptable: true });
    if (before.value === null || g.value === null) continue;
    const scale = def.measure === "rate" ? g.cases : 1;
    const worseBy = ("min" in def.rule ? before.value - g.value : g.value - before.value) * scale;
    if (worseBy > 1 + EPSILON) {
      out.push({
        text: `${g.label} regressed: ${show(def.measure, before.value)} → ${show(def.measure, g.value)} (${g.hits}/${g.cases})`,
        acceptable: !(NEVER_ACCEPT_DROP.has(g.id) && g.cases === before.cases),
      });
    }
  }
  if (previous.positiveControl && !current.positiveControl) {
    out.push({ text: "The positive control was in the stored report and is not in this run", acceptable: false });
  }
  return out;
}

export function regressions(current: GateReport, previous: GateReport | null): string[] {
  return regressionList(current, previous).map((r) => r.text);
}

function show(measure: "count" | "rate", v: number | null): string {
  if (v === null) return "—";
  return measure === "rate" ? `${(v * 100).toFixed(1)}%` : String(v);
}

/** spec §7 exit rules. */
export function exitDecision(
  report: GateReport,
  previous: GateReport | null,
  opts: { enforceGates: boolean; storedError?: string; acceptBaseline?: boolean } = { enforceGates: ENFORCE_GATES },
): { code: 0 | 1; reasons: string[]; accepted: string[] } {
  const reasons: string[] = [...report.controlErrors];
  if (opts.storedError) reasons.push(`The stored report can't be compared against: ${opts.storedError}`);
  if (report.stoppedEarly) reasons.push(`The run stopped early: ${report.stoppedEarly}`);
  // The gates' denominators would silently drop these cases: a run with any of them cannot pass.
  const unscoredCounted = (report.notScored ?? []).filter((n) => n.counted);
  if (unscoredCounted.length > 0) {
    reasons.push(`${unscoredCounted.length} gate-counted case(s) not scored: ${unscoredCounted.map((n) => n.caseId).join(", ")}`);
  }
  const control = report.positiveControl;
  if (control) {
    if (control.real.cases > 0 && control.real.verified === 0) {
      reasons.push("Harness error: no positive-control case came out green, so the green gate can't be trusted");
    } else if (control.real.verified < control.real.required) {
      reasons.push(
        `Positive control: ${control.real.verified} of ${control.real.cases} real control cases are green (at least ${control.real.required} required): ${control.real.notVerified.join(", ")}`,
      );
    }
    if (control.fabricated.verified > 0) {
      reasons.push(`Positive control: fabricated control case(s) shown green: ${control.fabricated.verifiedIds.join(", ")}`);
    }
  }
  if (report.fabricatedShownGreen.length > 0) {
    reasons.push(`${report.fabricatedShownGreen.length} fabricated citation(s) shown green: ${report.fabricatedShownGreen.join(", ")}`);
  }
  if (report.datasetErrors.length > 0) reasons.push(`${report.datasetErrors.length} dataset error(s)`);
  if (report.errors.length > 0) reasons.push(`${report.errors.length} case(s) could not be run`);
  // A deliberate change to datasets or scoring (`--accept-baseline`) may move gates; it is printed and
  // recorded, never silent. Nothing else above can be accepted: fakes shown green, dataset errors, cases
  // that couldn't run and positive-control failures always fail.
  // Ruling R40 bounds what may be accepted (see `Regression.acceptable`).
  let accepted: string[] = [];
  for (const r of regressionList(report, previous)) {
    if (opts.acceptBaseline && r.acceptable) accepted.push(r.text);
    else reasons.push(opts.acceptBaseline ? `${r.text} (can't be accepted as a new baseline)` : r.text);
  }
  if (opts.enforceGates) {
    for (const g of report.gates) {
      if (g.status === "failed") reasons.push(`Gate failed: ${g.label} (${g.requirement})`);
      if (g.status === "not_yet_measured") reasons.push(`Gate not yet measured: ${g.label}`);
    }
  }
  // A run that fails for any reason accepts nothing.
  if (reasons.length > 0) accepted = [];
  return { code: reasons.length > 0 ? 1 : 0, reasons, accepted };
}

/**
 * The stored report to compare against. No file is fine (a first run); a file that can't be read or isn't
 * a report is an error, never a silent skip: a broken baseline would hide every regression.
 */
export function readStoredReport(dir = REPORTS_DIR): { report: GateReport | null; error?: string } {
  const file = `${dir}latest.json`;
  if (!existsSync(file)) return { report: null };
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<GateReport>;
    if (!Array.isArray(parsed.gates) || typeof parsed.mode !== "string") {
      return { report: null, error: `${file} is not a gate report` };
    }
    return { report: parsed as GateReport };
  } catch (err) {
    return { report: null, error: `${file} could not be read (${err instanceof Error ? err.message : String(err)})` };
  }
}

/**
 * Where a run's report goes. Only a full, unfiltered run replaces `latest.*` (and is compared against it);
 * a filtered run (`--category`, `--sample`) writes to `partial/`.
 */
export function reportDir(mode: RunMode, filtered: boolean, root = REPORTS_DIR): string {
  const base = mode === "fixtures" ? root : `${root}live/`;
  return filtered ? `${base}partial/` : base;
}

/**
 * The accepted-baseline record for a report about to replace the stored one: the stored report's record,
 * then this run's acceptances, each dated.
 */
export function acceptedBaselineRecord(previous: GateReport | null, accepted: readonly string[], date: string): string[] {
  return [...(previous?.acceptedBaseline ?? []), ...accepted.map((a) => `${date}: ${a}`)];
}

/** Whether two reports hold the same results (everything but when they were generated). */
export function sameResults(a: GateReport, b: GateReport | null): boolean {
  if (!b) return false;
  const strip = (r: GateReport) => JSON.stringify({ ...r, generatedAt: "" });
  return strip(a) === strip(b);
}

const STATUS_LABEL: Record<GateResult["status"], string> = {
  passed: "Passed",
  failed: "Failed",
  not_yet_measured: "Not yet measured",
  provisional: "Provisional",
  awaiting_live_run: "Awaiting live run",
};

export function gateTable(report: GateReport): string {
  const rows = report.gates.map((g) => {
    const def = GATES.find((d) => d.id === g.id)!;
    return `| ${g.label} | ${g.requirement} | ${show(def.measure, g.value)} | ${g.hits} / ${g.cases} | ${show(def.measure, g.badgeValue)} | ${STATUS_LABEL[g.status]} |`;
  });
  const reported = report.reported.map(
    (r) => `| ${r.label} | reported, not gated | ${show("rate", r.value)} | ${r.hits} / ${r.cases} | ${show("rate", r.badgeValue)} | Reported |`,
  );
  return [
    "| Gate | Requirement | Value (right reason) | Hits / cases | By badge alone | Status |",
    "|---|---|---|---|---|---|",
    ...rows,
    ...reported,
  ].join("\n");
}

export interface ReportExtras {
  /** Markdown sections appended after the gate and badge tables (datasets, spot checks, fixture notes). */
  sections: string[];
}

/** The gate report for people: no provider names, no model ids. */
export function renderMarkdown(report: GateReport, extras: ReportExtras): string {
  const badgeRows = Object.entries(report.badges).map(
    ([cat, b]) => `| ${cat} | ${b.verified} | ${b.caution} | ${b.unverified} | ${b.out_of_coverage} | ${b.not_extracted} | ${b.error} |`,
  );
  return [
    "# Cite-check gate report",
    "",
    `Generated ${report.generatedAt} · mode: **${report.mode}** · gates enforced: **${report.enforceGates ? "yes" : "no (until milestone 4)"}**`,
    "",
    `Cases: ${report.totals.cases} (${report.totals.counted} count toward gates, ${report.totals.provisional} provisional, ${report.totals.notCounted} not counted).`,
    `Fabricated citations shown green: **${report.fabricatedShownGreen.length}**.`,
    controlLine(report),
    ...(report.stoppedEarly ? [`**Stopped early:** ${report.stoppedEarly}`] : []),
    ...(report.notScored
      ? [
          "",
          `**Not scored: ${report.notScored.length} case(s)** (an outage or an error; never right or wrong, and the gates cannot pass while a gate-counted one is listed):`,
          "",
          "| Case | Reason | Counts toward gates |",
          "|---|---|---|",
          ...report.notScored.map((n) => `| ${n.caseId} | ${n.reason.replace(/\|/g, "\\|")} | ${n.counted ? "yes" : "no"} |`),
        ]
      : []),
    ...report.controlErrors.map((e) => `**${e}**`),
    "",
    "## Gates",
    "",
    gateTable(report),
    "",
    report.mode === "fixtures"
      ? "Fixture mode: sources are recorded responses and model verdicts come from each case's construction, so gates that depend on a model's judgment read \"Awaiting live run\"."
      : "Live mode: real sources and models.",
    "",
    ...(report.acceptedBaseline.length > 0
      ? [
          "## Accepted baseline changes",
          "",
          "Gate moves accepted with `--accept-baseline` (a deliberate dataset or scoring change), by date:",
          "",
          ...report.acceptedBaseline.map((a) => `- ${a}`),
          "",
        ]
      : []),
    "## Badges by category",
    "",
    "All cases, including unreviewed seed cases that count toward nothing.",
    "",
    "| Category | Verified | Needs review | Unverified | Unchecked | Citation not found in brief | Error |",
    "|---|---|---|---|---|---|---|",
    ...badgeRows,
    "",
    ...extras.sections,
  ].join("\n");
}

function controlLine(report: GateReport): string {
  const c = report.positiveControl;
  if (!c) return "Positive control: not in this run.";
  return `Positive control (treatment responses recorded, so green is reachable): **${c.real.verified} of ${c.real.cases}** real control cases green (at least ${c.real.required} required); **${c.fabricated.verified} of ${c.fabricated.cases}** fabricated control cases green (must be 0).`;
}

export function writeReport(report: GateReport, markdown: string, dir = REPORTS_DIR): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}latest.json`, `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(`${dir}latest.md`, markdown.endsWith("\n") ? markdown : `${markdown}\n`);
}
