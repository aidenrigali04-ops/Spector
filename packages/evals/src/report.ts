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
}

export function buildReport(params: {
  outcomes: readonly CiteCheckOutcome[];
  mode: RunMode;
  generatedAt: string;
  datasetErrors?: string[];
  enforceGates?: boolean;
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
  };
}

const EPSILON = 1e-9;

/**
 * Gates that moved the wrong way by more than one case since the stored report (same mode only). The
 * change is measured in cases: the rate difference times the cases measured now.
 */
export function regressions(current: GateReport, previous: GateReport | null): string[] {
  if (!previous || previous.mode !== current.mode) return [];
  const out: string[] = [];
  for (const g of current.gates) {
    const before = previous.gates.find((p) => p.id === g.id);
    const def = GATES.find((d) => d.id === g.id)!;
    if (!before || before.value === null || g.value === null) continue;
    const scale = def.measure === "rate" ? g.cases : 1;
    const worseBy = ("min" in def.rule ? before.value - g.value : g.value - before.value) * scale;
    if (worseBy > 1 + EPSILON) {
      out.push(`${g.label} regressed: ${show(def.measure, before.value)} → ${show(def.measure, g.value)} (${g.hits}/${g.cases})`);
    }
  }
  return out;
}

function show(measure: "count" | "rate", v: number | null): string {
  if (v === null) return "—";
  return measure === "rate" ? `${(v * 100).toFixed(1)}%` : String(v);
}

/** spec §7 exit rules. */
export function exitDecision(
  report: GateReport,
  previous: GateReport | null,
  opts: { enforceGates: boolean } = { enforceGates: ENFORCE_GATES },
): { code: 0 | 1; reasons: string[] } {
  const reasons: string[] = [];
  if (report.fabricatedShownGreen.length > 0) {
    reasons.push(`${report.fabricatedShownGreen.length} fabricated citation(s) shown green: ${report.fabricatedShownGreen.join(", ")}`);
  }
  if (report.datasetErrors.length > 0) reasons.push(`${report.datasetErrors.length} dataset error(s)`);
  if (report.errors.length > 0) reasons.push(`${report.errors.length} case(s) could not be run`);
  reasons.push(...regressions(report, previous));
  if (opts.enforceGates) {
    for (const g of report.gates) {
      if (g.status === "failed") reasons.push(`Gate failed: ${g.label} (${g.requirement})`);
      if (g.status === "not_yet_measured") reasons.push(`Gate not yet measured: ${g.label}`);
    }
  }
  return { code: reasons.length > 0 ? 1 : 0, reasons };
}

export function readStoredReport(dir = REPORTS_DIR): GateReport | null {
  const file = `${dir}latest.json`;
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as GateReport;
  } catch {
    return null;
  }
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
    return `| ${g.label} | ${g.requirement} | ${show(def.measure, g.value)} | ${g.hits} / ${g.cases} | ${STATUS_LABEL[g.status]} |`;
  });
  const reported = report.reported.map(
    (r) => `| ${r.label} | reported, not gated | ${show("rate", r.value)} | ${r.hits} / ${r.cases} | Reported |`,
  );
  return ["| Gate | Requirement | Value | Hits / cases | Status |", "|---|---|---|---|---|", ...rows, ...reported].join("\n");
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
    "",
    "## Gates",
    "",
    gateTable(report),
    "",
    report.mode === "fixtures"
      ? "Fixture mode: sources are recorded responses and model verdicts come from each case's construction, so gates that depend on a model's judgment read \"Awaiting live run\"."
      : "Live mode: real sources and models.",
    "",
    "## Badges by category",
    "",
    "All cases, including unreviewed seed cases that count toward nothing.",
    "",
    "| Category | Verified | Needs review | Unverified | Not covered | Citation not found in brief | Error |",
    "|---|---|---|---|---|---|---|",
    ...badgeRows,
    "",
    ...extras.sections,
  ].join("\n");
}

export function writeReport(report: GateReport, markdown: string, dir = REPORTS_DIR): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}latest.json`, `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(`${dir}latest.md`, markdown.endsWith("\n") ? markdown : `${markdown}\n`);
}
