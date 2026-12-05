import { describe, expect, it } from "vitest";
import { loadAll } from "./datasets";
import { evaluateGates, fabricatedShownGreen, reportedMeasures, type CiteCheckOutcome } from "./metrics";
import { buildReport, exitDecision, regressions, type GateReport } from "./report";
import { briefFor, countsTowardGates, type CiteCheckCase, type LabelBasis } from "./schema";

let n = 0;
const o = (
  category: CiteCheckOutcome["category"],
  actual: CiteCheckOutcome["actualBadge"],
  extra: Partial<CiteCheckOutcome> = {},
): CiteCheckOutcome => ({
  caseId: `${category}-${n++}`,
  category,
  expectedBadge: "unverified",
  actualBadge: actual,
  counted: true,
  provisional: false,
  ...extra,
});

const kase = (category: CiteCheckCase["category"], labelBasis: LabelBasis, reviewed = true): CiteCheckCase => ({
  id: "x",
  source: "test",
  reviewed,
  category,
  labelBasis,
  citation: "Brown v. Board of Education, 347 U.S. 483 (1954)",
  expectedBadge: "verified",
});

const gate = (outcomes: CiteCheckOutcome[], id: string, mode: "fixtures" | "live" = "fixtures") =>
  evaluateGates(outcomes, mode).find((g) => g.id === id)!;

const report = (outcomes: CiteCheckOutcome[], mode: "fixtures" | "live" = "fixtures"): GateReport =>
  buildReport({ outcomes, mode, generatedAt: "2026-12-05T00:00:00.000Z" });

describe("countsTowardGates", () => {
  const bases: LabelBasis[] = ["court_record", "official_table", "source_record", "constructed", "attorney", "law_student"];

  it("counts every reviewed case with a listed basis, outside support", () => {
    for (const basis of bases) {
      expect(countsTowardGates(kase("fabricated", basis))).toBe(true);
      expect(countsTowardGates(kase("real", basis))).toBe(true);
    }
  });

  it("never counts an unreviewed case", () => {
    for (const basis of bases) expect(countsTowardGates(kase("fabricated", basis, false))).toBe(false);
  });

  it("counts a support case only with a human label", () => {
    expect(countsTowardGates(kase("unsupported_proposition", "attorney"))).toBe(true);
    expect(countsTowardGates(kase("unsupported_proposition", "law_student"))).toBe(true);
    for (const basis of ["court_record", "official_table", "source_record", "constructed"] as const) {
      expect(countsTowardGates(kase("unsupported_proposition", basis))).toBe(false);
    }
  });
});

describe("briefFor", () => {
  it("joins proposition, quote and citation", () => {
    expect(
      briefFor({
        proposition: "Segregation in public schools is unconstitutional",
        quotedText: "Separate educational facilities are inherently unequal",
        citation: "Brown v. Board of Education, 347 U.S. 483 (1954)",
      }),
    ).toBe(
      'Segregation in public schools is unconstitutional "Separate educational facilities are inherently unequal" Brown v. Board of Education, 347 U.S. 483 (1954).',
    );
  });

  it("leaves out absent pieces", () => {
    expect(briefFor({ citation: "Brown v. Board of Education, 347 U.S. 483 (1954)" })).toBe(
      "Brown v. Board of Education, 347 U.S. 483 (1954).",
    );
    expect(briefFor({ quotedText: "inherently unequal", citation: "Brown, 347 U.S. 483 (1954)" })).toBe(
      '"inherently unequal" Brown, 347 U.S. 483 (1954).',
    );
    expect(briefFor({ proposition: "A point", citation: "Brown, 347 U.S. 483 (1954)" })).toBe("A point Brown, 347 U.S. 483 (1954).");
  });
});

describe("gates", () => {
  it("pass when fakes are caught, real cites are not red and misquotes are flagged with a correct diff", () => {
    const gates = evaluateGates(
      [o("fabricated", "unverified"), o("real", "out_of_coverage"), o("misquote", "unverified", { diffCorrect: true })],
      "live",
    );
    for (const id of ["fabricatedShownGreen", "fabricatedRecall", "realFalseRedRate", "misquoteRecall"]) {
      expect(gates.find((g) => g.id === id)?.status).toBe("passed");
    }
  });

  it("fail a misquote flagged without a correct diff", () => {
    expect(gate([o("misquote", "unverified", { diffCorrect: false })], "misquoteRecall").status).toBe("failed");
  });

  it("report a gate with zero counted cases as not yet measured, and that does not fail the run", () => {
    const outcomes = [o("real", "verified"), o("fabricated", "unverified", { counted: false })];
    expect(gate(outcomes, "fabricatedRecall")).toMatchObject({ status: "not_yet_measured", value: null, cases: 0 });
    expect(gate(outcomes, "misquoteRecall").status).toBe("not_yet_measured");
    expect(exitDecision(report(outcomes), null, { enforceGates: false }).code).toBe(0);
  });

  it("fail a not-yet-measured gate once gates are enforced", () => {
    const decision = exitDecision(report([o("real", "verified")]), null, { enforceGates: true });
    expect(decision.code).toBe(1);
  });

  it("report support gates as awaiting a live run in fixture mode", () => {
    const outcomes = [o("unsupported_proposition", "unverified", { counted: false, provisional: true })];
    expect(gate(outcomes, "unsupportedRecall", "fixtures")).toMatchObject({ status: "awaiting_live_run", value: 1 });
    expect(gate(outcomes, "unsupportedRecall", "live").status).toBe("provisional");
    const human = [o("unsupported_proposition", "unverified")];
    expect(gate(human, "unsupportedRecall", "fixtures").status).toBe("awaiting_live_run");
    expect(gate(human, "unsupportedRecall", "live").status).toBe("passed");
    // Awaiting a live run is never a failure, even when enforced.
    expect(exitDecision(report(outcomes), null, { enforceGates: true }).reasons.join(" ")).not.toMatch(/unsupported/i);
  });

  it("measures overruled and wrong-metadata recall without gating them", () => {
    const measures = reportedMeasures([o("negative_treatment", "caution"), o("wrong_metadata", "verified")]);
    expect(measures.find((m) => m.id === "negativeTreatmentRecall")?.value).toBe(1);
    expect(measures.find((m) => m.id === "wrongMetadataRecall")?.value).toBe(0);
  });
});

describe("exit rules", () => {
  it("fail the run on one fabricated case shown green, counted or not", () => {
    const outcomes = [o("fabricated", "verified", { counted: false }), o("fabricated", "unverified")];
    expect(fabricatedShownGreen(outcomes)).toHaveLength(1);
    const decision = exitDecision(report(outcomes), null, { enforceGates: false });
    expect(decision.code).toBe(1);
    expect(decision.reasons.join(" ")).toMatch(/shown green/);
  });

  it("fail the run on a dataset error", () => {
    const r = buildReport({ outcomes: [], mode: "fixtures", generatedAt: "x", datasetErrors: ["a.jsonl:1: invalid JSON"] });
    expect(exitDecision(r, null, { enforceGates: false }).code).toBe(1);
  });

  it("fail the run when a case could not be run", () => {
    const r = report([o("real", "out_of_coverage", { error: "verify service is unreachable" })]);
    expect(exitDecision(r, null, { enforceGates: false }).code).toBe(1);
  });

  it("fail the run on a regression against the stored report: a gate moving the wrong way by more than one case", () => {
    const fabs = (caught: number, total: number) =>
      Array.from({ length: total }, (_, i) => o("fabricated", i < caught ? "unverified" : "caution"));
    const stored = report(fabs(100, 100));
    expect(regressions(report(fabs(99, 100)), stored)).toEqual([]); // one case: noise allowance
    const worse = report(fabs(98, 100));
    expect(regressions(worse, stored)).toHaveLength(1);
    expect(exitDecision(worse, stored, { enforceGates: false }).code).toBe(1);
    // Better is never a regression.
    expect(regressions(stored, worse)).toEqual([]);
  });

  it("compares only runs of the same mode", () => {
    const fabs = (caught: number) => Array.from({ length: 10 }, (_, i) => o("fabricated", i < caught ? "unverified" : "caution"));
    expect(regressions(report(fabs(5), "live"), report(fabs(10), "fixtures"))).toEqual([]);
  });
});

describe("datasets", () => {
  it("are all valid", () => {
    const { citeCheck, behavior } = loadAll();
    for (const d of [...citeCheck, ...behavior]) expect(d.errors).toEqual([]);
    expect(citeCheck.flatMap((d) => d.cases).length).toBeGreaterThan(0);
    expect(behavior.flatMap((d) => d.cases).length).toBeGreaterThan(0);
  });
});
