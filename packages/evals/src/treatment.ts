import { FIXED_ROLES, treatmentCheck, userText, type ResolvedCase, type StructuredModel, type StructuredRequest, type StructuredResult } from "@spector/brain";
import { MemoryCache, scanForTreatment, shortNames } from "@spector/sources";
import { z } from "zod";
import { loadJsonl } from "./datasets";
import { FixtureFetch, loadFixtureStore } from "./fixture-fetch";
import { fixtureTreatmentLabel } from "./fixture-model";
import { FIXTURE_TODAY } from "./runner";
import { LabelBasis } from "./schema";

/**
 * The treatment gates (PLAN.md §3.7, "Overruled / negative treatment: recall, reported separately"). On
 * fixtures they measure the code: the table lookup, the status built from it, and the flagging of passages.
 * Whether the reader labels a flagged passage rightly depends on the model, so those gates read "awaiting live
 * run" until `pnpm evals:live` has run with the owner's yes.
 */
export const TREATMENT_DATASET = "treatment.jsonl";
export const TREATMENT_FIXTURE_NOTE =
  "On fixtures these gates measure the code, not the model. Table recall is circular (labels and engine read the same Library of Congress table) and proves the lookup, not coverage. " +
  "The no-treatment cases read CourtListener searches derived from the 2026-12-04 recordings, with a reader that says neutral, so they guard the pipeline against inventing negative treatment. Their labels come from that same recorded search (older query terms), so this gate is partly circular. The later opinions' full texts these cases read were recorded on 2026-12-07 (`pnpm --filter @spector/evals record:cl`, CourtListener only, no model); treatment never passes on an excerpt alone.";

export const TreatmentCase = z.object({
  id: z.string().min(1),
  kind: z.enum(["case", "passage"]),
  labelBasis: LabelBasis,
  source: z.string().min(1),
  reviewed: z.boolean(),
  reviewer: z.string().optional(),
  caseName: z.string().min(1),
  citation: z.string().min(1),
  courtId: z.string(),
  clusterId: z.number().int().nullable(),
  expectedStatus: z.enum(["overruled", "none_found"]).optional(),
  treatedBy: z.string().optional(),
  passage: z.string().optional(),
  expectedFlag: z.boolean().optional(),
  expectedLabel: z.enum(["negative", "caution", "neutral"]).optional(),
});
export type TreatmentCase = z.infer<typeof TreatmentCase>;

export type TreatmentGateId =
  | "treatment.table_recall"
  | "treatment.no_treatment_flagged"
  | "treatment.flag_recall"
  | "treatment.false_flags"
  | "treatment.reader_recall"
  | "treatment.reader_precision";

export interface TreatmentGateResult {
  id: TreatmentGateId;
  label: string;
  requirement: string;
  status: "passed" | "failed" | "awaiting live run";
  value: number | null;
  hits: number;
  cases: number;
  failing: string[];
}

export interface TreatmentOutcome {
  caseId: string;
  kind: "case" | "passage";
  counted: boolean;
  /** case: the status reached (or "not_checked"); passage: "flagged" or "not_flagged". */
  actual: string;
  expected: string;
}

/** A reader for fixture runs: never a judgment. Neutral for every passage of a case with no treatment. */
class FixtureReader implements StructuredModel {
  calls = 0;
  constructor(private readonly negative: boolean) {}
  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls += 1;
    if (req.binding !== FIXED_ROLES.treatmentPassage) throw new Error("The treatment fixture reader answers only the treatment reader.");
    return { data: req.schema.parse(fixtureTreatmentLabel(userText(req.user), this.negative)), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  }
}

function resolved(c: TreatmentCase): ResolvedCase {
  const scotus = c.courtId === "scotus";
  return {
    sourceId: c.clusterId !== null ? `cl:${c.clusterId}` : "eval",
    label: "CourtListener",
    name: c.caseName,
    courtId: c.courtId,
    courtName: scotus ? "Supreme Court of the United States" : "",
    federal: true,
    decisionDate: "",
    year: "",
    firstPage: null,
    lastPage: null,
    cap: null,
    clusterId: c.clusterId,
    citations: [c.citation],
  };
}

const citeParts = (cite: string) => {
  const m = /^(\d+)\s+(.+?)\s+(\d+)$/.exec(cite);
  return m ? { volume: m[1], reporter: m[2], page: m[3] } : {};
};

export function loadTreatmentCases(): { cases: TreatmentCase[]; errors: string[] } {
  const r = loadJsonl(TREATMENT_DATASET, TreatmentCase);
  return { cases: r.cases, errors: r.errors };
}

/** Runs every treatment case on fixtures. `misses`: source requests with no recording. */
export async function runTreatmentEvals(opts: { misses?: string[]; outcomes?: TreatmentOutcome[] } = {}): Promise<TreatmentGateResult[]> {
  const { cases } = loadTreatmentCases();
  const fetcher = new FixtureFetch(loadFixtureStore());
  const outcomes: TreatmentOutcome[] = [];
  for (const c of cases) {
    const counted = c.reviewed;
    if (c.kind === "passage") {
      const flagged = scanForTreatment(c.passage ?? "", { cites: [c.citation], names: shortNames(c.caseName) }).length > 0;
      outcomes.push({ caseId: c.id, kind: "passage", counted, actual: flagged ? "flagged" : "not_flagged", expected: c.expectedFlag ? "flagged" : "not_flagged" });
      continue;
    }
    const sources = { fetch: fetcher.fetch as typeof fetch, cache: new MemoryCache(), courtListenerToken: "fixture" };
    const { result } = await treatmentCheck(
      resolved(c),
      { sources, model: new FixtureReader(c.expectedStatus === "overruled"), today: FIXTURE_TODAY },
      citeParts(c.citation),
    );
    outcomes.push({ caseId: c.id, kind: "case", counted, actual: result.treatment?.status ?? "not_checked", expected: c.expectedStatus ?? "" });
  }
  opts.outcomes?.push(...outcomes);
  opts.misses?.push(...fetcher.misses);
  return evaluateTreatmentGates(outcomes, cases);
}

/** Scores the treatment gates over reviewed cases. A gate with no reviewed case is never passed. */
export function evaluateTreatmentGates(outcomes: readonly TreatmentOutcome[], cases: readonly TreatmentCase[]): TreatmentGateResult[] {
  const byId = new Map(cases.map((c) => [c.id, c]));
  const counted = outcomes.filter((o) => o.counted);
  const of = (pred: (o: TreatmentOutcome, c: TreatmentCase) => boolean) => counted.filter((o) => pred(o, byId.get(o.caseId)!));
  const rate = (id: TreatmentGateId, label: string, requirement: string, pool: TreatmentOutcome[], right: (o: TreatmentOutcome) => boolean, min: number): TreatmentGateResult => {
    const hits = pool.filter(right).length;
    const value = pool.length ? hits / pool.length : null;
    return { id, label, requirement, status: value === null ? "failed" : value >= min ? "passed" : "failed", value, hits, cases: pool.length, failing: pool.filter((o) => !right(o)).map((o) => o.caseId) };
  };
  const count = (id: TreatmentGateId, label: string, requirement: string, pool: TreatmentOutcome[], wrong: (o: TreatmentOutcome) => boolean): TreatmentGateResult => {
    const bad = pool.filter(wrong);
    return { id, label, requirement, status: pool.length === 0 ? "failed" : bad.length === 0 ? "passed" : "failed", value: bad.length, hits: bad.length, cases: pool.length, failing: bad.map((o) => o.caseId) };
  };
  const awaiting = (id: TreatmentGateId, label: string, requirement: string, pool: TreatmentOutcome[]): TreatmentGateResult => ({
    id, label, requirement, status: "awaiting live run", value: null, hits: 0, cases: pool.length, failing: [],
  });
  const table = of((o, c) => o.kind === "case" && c.labelBasis === "official_table");
  const none = of((o, c) => o.kind === "case" && c.expectedStatus === "none_found");
  const flagWanted = of((o, c) => o.kind === "passage" && c.expectedFlag === true);
  const flagUnwanted = of((o, c) => o.kind === "passage" && c.expectedFlag === false);
  const treated = of((o, c) => o.kind === "passage" && c.expectedFlag === true && c.expectedLabel !== "neutral");
  const flaggedNeutral = of((o, c) => o.kind === "passage" && c.expectedFlag === true && c.expectedLabel === "neutral");
  return [
    rate("treatment.table_recall", "Treatment recall: overruled decisions the table lists, shown overruled", "100% (deterministic)", table, (o) => o.actual === "overruled", 1),
    count("treatment.no_treatment_flagged", "Cases with no recorded negative treatment not shown as none found (flagged, unconfirmed or not checked)", "0", none, (o) => o.actual !== "none_found"),
    rate("treatment.flag_recall", "Constructed passages with a signal about the case, flagged for the reader", "100% (deterministic)", flagWanted, (o) => o.actual === "flagged", 1),
    count("treatment.false_flags", "Constructed passages with no signal near the case, flagged anyway", "0", flagUnwanted, (o) => o.actual === "flagged"),
    awaiting("treatment.reader_recall", "Treatment recall: flagged negative or caution passages the reader labels so", "Measured and published (PLAN.md §3.7)", treated),
    awaiting("treatment.reader_precision", "Flagged neutral passages the reader labels negative or caution", "Measured and published", flaggedNeutral),
  ];
}

/** Whether the treatment gates fail the run: a measured gate that failed. "Awaiting live run" does not fail it. */
export function treatmentRunFails(gates: readonly TreatmentGateResult[]): boolean {
  return gates.some((g) => g.status === "failed");
}

const shown = (g: TreatmentGateResult) =>
  g.value === null ? "awaiting live run" : g.requirement.startsWith("100%") ? `${(g.value * 100).toFixed(1)}%` : String(g.value);

export function treatmentGateLine(g: TreatmentGateResult): string {
  return `${g.id}: ${shown(g)} (${g.hits}/${g.cases}) ${g.status}`;
}

/** The treatment report (no timestamp, so an unchanged run leaves the file unchanged). */
export function renderTreatmentMarkdown(gates: readonly TreatmentGateResult[], outcomes: readonly TreatmentOutcome[], misses: number): string {
  const failing = gates.flatMap((g) => g.failing.map((id) => `- ${g.id}: ${id}`));
  return [
    "# Treatment gate report",
    "",
    `Mode: **fixtures**. ${TREATMENT_FIXTURE_NOTE}`,
    "",
    "Treatment recall is reported here, apart from the cite-check gates (PLAN.md §3.7).",
    "",
    `Cases: ${outcomes.length} (${outcomes.filter((o) => o.counted).length} reviewed, construction-verified): ${outcomes.filter((o) => o.kind === "case").length} whole cases, ${outcomes.filter((o) => o.kind === "passage").length} constructed passages.`,
    "",
    "| Gate | Requirement | Value | Hits / cases | Status |",
    "|---|---|---|---|---|",
    ...gates.map((g) => `| ${g.label} (\`${g.id}\`) | ${g.requirement} | ${shown(g)} | ${g.hits} / ${g.cases} | ${g.status} |`),
    "",
    `Source requests with no recording (later opinions' texts, read from their search excerpt instead): ${misses}.`,
    "",
    ...(failing.length ? ["## Cases against their gate", "", ...failing, ""] : []),
  ].join("\n");
}
