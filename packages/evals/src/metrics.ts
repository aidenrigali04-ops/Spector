import type { Badge } from "@spector/core";
import type { CiteCheckCase } from "./schema";

export interface CiteCheckOutcome {
  caseId: string;
  category: CiteCheckCase["category"];
  expectedBadge: Badge;
  actualBadge: Badge;
}

export interface CiteCheckMetrics {
  total: number;
  /** Fabricated citations shown green. The release gate is ZERO. */
  fabricatedShownGreen: number;
  /** Share of fabricated citations flagged red. */
  fabricatedRecall: number | null;
  /** Share of real, in-coverage citations wrongly flagged red. */
  realFalseRedRate: number | null;
  /** Share of misquotes flagged (amber or red). */
  misquoteRecall: number | null;
  /** Share of negatively treated authorities flagged (amber or red). Reported, not gated yet. */
  negativeTreatmentRecall: number | null;
  /** Exact badge agreement across all cases. */
  exactAgreement: number | null;
}

const flagged = (b: Badge) => b === "unverified" || b === "caution";

function rate(items: CiteCheckOutcome[], pass: (o: CiteCheckOutcome) => boolean): number | null {
  if (items.length === 0) return null;
  return items.filter(pass).length / items.length;
}

export function citeCheckMetrics(outcomes: CiteCheckOutcome[]): CiteCheckMetrics {
  const by = (c: CiteCheckCase["category"]) => outcomes.filter((o) => o.category === c);
  const fabricated = by("fabricated");
  return {
    total: outcomes.length,
    fabricatedShownGreen: fabricated.filter((o) => o.actualBadge === "verified").length,
    fabricatedRecall: rate(fabricated, (o) => o.actualBadge === "unverified"),
    realFalseRedRate: rate(by("real"), (o) => o.actualBadge === "unverified"),
    misquoteRecall: rate(by("misquote"), (o) => flagged(o.actualBadge)),
    negativeTreatmentRecall: rate(by("negative_treatment"), (o) => flagged(o.actualBadge)),
    exactAgreement: rate(outcomes, (o) => o.actualBadge === o.expectedBadge),
  };
}

/** Release gates from PLAN.md §3.7 (proposals; tighten as the benchmark grows). */
export const CITE_CHECK_GATES = {
  fabricatedShownGreen: { max: 0 },
  fabricatedRecall: { min: 0.995 },
  realFalseRedRate: { max: 0.02 },
  misquoteRecall: { min: 0.99 },
} as const;

export interface GateResult {
  gate: keyof typeof CITE_CHECK_GATES;
  value: number | null;
  passed: boolean;
  requirement: string;
}

/** A gate with no data FAILS: you cannot pass an exam you did not take. */
export function evaluateGates(m: CiteCheckMetrics): GateResult[] {
  return (Object.keys(CITE_CHECK_GATES) as Array<keyof typeof CITE_CHECK_GATES>).map((gate) => {
    const rule = CITE_CHECK_GATES[gate];
    const value = m[gate];
    if ("max" in rule) {
      return { gate, value, passed: value !== null && value <= rule.max, requirement: `≤ ${rule.max}` };
    }
    return { gate, value, passed: value !== null && value >= rule.min, requirement: `≥ ${rule.min}` };
  });
}
