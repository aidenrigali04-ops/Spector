import { describe, expect, it } from "vitest";
import { loadAll } from "./datasets";
import { evaluateGates, fabricatedShownGreen, reportedMeasures, type CiteCheckOutcome } from "./metrics";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crossFileDuplicates } from "./datasets";
import {
  acceptedBaselineRecord,
  buildReport,
  controlHarnessErrors,
  exitDecision,
  loadControlIds,
  readStoredReport,
  regressions,
  renderMarkdown,
  reportDir,
  sameResults,
  type GateReport,
} from "./report";
import { CiteCheckCase as CiteCheckCaseSchema } from "./schema";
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
    const supportFailed = { checks: { proposition_support: "fail" as const } };
    const outcomes = [o("unsupported_proposition", "unverified", { counted: false, provisional: true, ...supportFailed })];
    expect(gate(outcomes, "unsupportedRecall", "fixtures")).toMatchObject({ status: "awaiting_live_run", value: 1 });
    expect(gate(outcomes, "unsupportedRecall", "live").status).toBe("provisional");
    const human = [o("unsupported_proposition", "unverified", supportFailed)];
    expect(gate(human, "unsupportedRecall", "fixtures").status).toBe("awaiting_live_run");
    expect(gate(human, "unsupportedRecall", "live").status).toBe("passed");
    // Awaiting a live run is never a failure, even when enforced.
    expect(exitDecision(report(outcomes), null, { enforceGates: true }).reasons.join(" ")).not.toMatch(/unsupported/i);
  });

  it("count an unsupported proposition as caught only when the support check fails or warns", () => {
    const outcomes = [
      o("unsupported_proposition", "unverified", { checks: { proposition_support: "fail" } }),
      o("unsupported_proposition", "caution", { checks: { proposition_support: "warn" } }),
      // Amber because the proposition couldn't be read: flagged by badge, not caught.
      o("unsupported_proposition", "caution", { checks: { proposition_support: "uncertain" } }),
      // Red because of the quote, not support.
      o("unsupported_proposition", "unverified", { checks: { proposition_support: "pass", quote_fidelity: "fail" } }),
    ];
    const g = gate(outcomes, "unsupportedRecall", "live");
    expect(g).toMatchObject({ hits: 2, cases: 4, value: 0.5, badgeHits: 4, badgeValue: 1 });
  });

  it("count an overruled decision as flagged only when the treatment check warns", () => {
    const m = reportedMeasures([
      o("negative_treatment", "caution", { checks: { treatment: "warn" } }),
      o("negative_treatment", "caution", { checks: { treatment: "out_of_coverage", proposition_support: "uncertain" } }),
    ]).find((r) => r.id === "negativeTreatmentRecall")!;
    expect(m).toMatchObject({ hits: 1, value: 0.5, badgeHits: 2, badgeValue: 1 });
  });

  it("measures overruled and wrong-metadata recall without gating them", () => {
    const measures = reportedMeasures([
      o("negative_treatment", "caution", { checks: { treatment: "warn" } }),
      o("wrong_metadata", "verified", { checks: { metadata: "pass" } }),
    ]);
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

  it("accept regressions only when asked, and never a fabricated case shown green", () => {
    const fabs = (caught: number, total = 10) => Array.from({ length: total }, (_, i) => o("fabricated", i < caught ? "unverified" : "caution"));
    const stored = report(fabs(10));
    // Not asked: a regression fails. Asked, with the dataset changed (12 cases): accepted.
    expect(exitDecision(report(fabs(5, 12)), stored, { enforceGates: false }).code).toBe(1);
    const accepted = exitDecision(report(fabs(5, 12)), stored, { enforceGates: false, acceptBaseline: true });
    expect(accepted.code).toBe(0);
    expect(accepted.accepted).toHaveLength(1);
    const green = report([...fabs(5), o("fabricated", "verified")]);
    expect(exitDecision(green, stored, { enforceGates: false, acceptBaseline: true }).code).toBe(1);
  });

  it("treat a gate that was measured and no longer is as a regression", () => {
    const stored = report([o("misquote", "unverified", { diffCorrect: true })]);
    const now = report([o("real", "out_of_coverage")]);
    expect(regressions(now, stored).join(" ")).toMatch(/Misquotes caught with a correct diff is no longer measured/);
    expect(exitDecision(now, stored, { enforceGates: false }).code).toBe(1);
  });

  it("treat fewer counted cases for a gate as a regression, even at the same rate", () => {
    const fabs = (n: number) => Array.from({ length: n }, () => o("fabricated", "unverified"));
    const out = regressions(report(fabs(90)), report(fabs(100)));
    expect(out.some((r) => /fewer cases: 100 → 90/.test(r))).toBe(true);
  });

  it("fail the run when the stored report is corrupt, never skipping the comparison", () => {
    const dir = `${mkdtempSync(join(tmpdir(), "evals-"))}/`;
    expect(readStoredReport(dir)).toEqual({ report: null });
    writeFileSync(`${dir}latest.json`, "{ not json");
    const corrupt = readStoredReport(dir);
    expect(corrupt.report).toBeNull();
    expect(corrupt.error).toMatch(/could not be read/);
    writeFileSync(`${dir}latest.json`, JSON.stringify({ hello: "world" }));
    expect(readStoredReport(dir).error).toMatch(/not a gate report/);
    const decision = exitDecision(report([o("fabricated", "unverified")]), null, { enforceGates: false, storedError: corrupt.error! });
    expect(decision.code).toBe(1);
  });

  it("compares only runs of the same mode", () => {
    const fabs = (caught: number) => Array.from({ length: 10 }, (_, i) => o("fabricated", i < caught ? "unverified" : "caution"));
    expect(regressions(report(fabs(5), "live"), report(fabs(10), "fixtures"))).toEqual([]);
  });
});

describe("where reports go", () => {
  it("writes latest.* only for a full run; a filtered run goes to partial/", () => {
    expect(reportDir("fixtures", false, "/r/")).toBe("/r/");
    expect(reportDir("fixtures", true, "/r/")).toBe("/r/partial/");
    expect(reportDir("live", false, "/r/")).toBe("/r/live/");
    expect(reportDir("live", true, "/r/")).toBe("/r/live/partial/");
  });

  it("leaves latest.* alone when only the timestamp changed", () => {
    const a = buildReport({ outcomes: [o("fabricated", "unverified", { caseId: "x" })], mode: "fixtures", generatedAt: "2026-12-05T00:00:00Z" });
    const b = { ...a, generatedAt: "2026-12-06T00:00:00Z" };
    expect(sameResults(b, a)).toBe(true);
    expect(sameResults(b, null)).toBe(false);
    const c = buildReport({ outcomes: [o("fabricated", "caution", { caseId: "x" })], mode: "fixtures", generatedAt: "2026-12-06T00:00:00Z" });
    expect(sameResults(c, a)).toBe(false);
  });
});

describe("positive control", () => {
  const ctl = { real: ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8", "r9", "r10"], fabricated: ["f1", "f2"] };
  const run = (greens: number, fabGreen = 0) =>
    buildReport({
      outcomes: [
        ...ctl.real.map((id, i) => o("real", i < greens ? "verified" : "out_of_coverage", { caseId: id })),
        ...ctl.fabricated.map((id, i) => o("fabricated", i < fabGreen ? "verified" : "unverified", { caseId: id })),
      ],
      mode: "fixtures",
      generatedAt: "x",
      control: ctl,
    });

  it("passes with at least 8 of the real control cases green and no fabricated one", () => {
    const r = run(8);
    expect(r.positiveControl).toMatchObject({ real: { cases: 10, verified: 8, required: 8 }, fabricated: { verified: 0 } });
    expect(exitDecision(r, null, { enforceGates: false }).code).toBe(0);
  });

  it("fails with fewer than 8 real control cases green", () => {
    expect(exitDecision(run(7), null, { enforceGates: false }).reasons.join(" ")).toMatch(/7 of 10 real control cases/);
  });

  it("calls zero green controls a harness error", () => {
    const d = exitDecision(run(0), null, { enforceGates: false });
    expect(d.code).toBe(1);
    expect(d.reasons.join(" ")).toMatch(/Harness error/);
  });

  it("fails when a fabricated control case is green", () => {
    expect(exitDecision(run(10, 1), null, { enforceGates: false }).code).toBe(1);
  });

  it("is absent from a run without control cases (a partial run)", () => {
    const r = buildReport({ outcomes: [o("real", "verified", { caseId: "zz" })], mode: "fixtures", generatedAt: "x", control: ctl });
    expect(r.positiveControl).toBeNull();
  });
});

describe("positive control on a full run", () => {
  const ids = { real: ["r1", "r2"], fabricated: ["f1"] };
  const datasetIds = new Set(["r1", "r2", "f1", "other"]);
  const ran = (...caseIds: string[]) => caseIds.map((id) => o("real", "verified", { caseId: id }));
  const tmp = () => `${mkdtempSync(join(tmpdir(), "evals-ctl-"))}/`;

  it("is a harness error when the control file is missing or unreadable", () => {
    const dir = tmp();
    const missing = loadControlIds(`${dir}positive-control.json`);
    expect(missing.ids).toBeNull();
    expect(controlHarnessErrors({ loaded: missing, datasetIds, outcomes: ran("r1", "r2", "f1") })[0]).toMatch(/Harness error.*missing/);
    writeFileSync(`${dir}positive-control.json`, "{ nope");
    expect(loadControlIds(`${dir}positive-control.json`).error).toMatch(/could not be read/);
    writeFileSync(`${dir}positive-control.json`, JSON.stringify({ real: [] , fabricated: [] }));
    expect(loadControlIds(`${dir}positive-control.json`).error).toMatch(/does not list/);
    writeFileSync(`${dir}positive-control.json`, JSON.stringify(ids));
    expect(loadControlIds(`${dir}positive-control.json`)).toEqual({ ids });
  });

  it("is a harness error when a listed control case is not in the datasets", () => {
    const errs = controlHarnessErrors({ loaded: { ids: { ...ids, real: [...ids.real, "gone"] } }, datasetIds, outcomes: ran("r1", "r2", "f1") });
    expect(errs.join(" ")).toMatch(/not in the datasets: gone/);
  });

  it("is a harness error when fewer control cases ran than the file lists", () => {
    expect(controlHarnessErrors({ loaded: { ids }, datasetIds, outcomes: ran("r1", "f1") }).join(" ")).toMatch(/2 of 3 positive-control cases ran \(not run: r2\)/);
    expect(controlHarnessErrors({ loaded: { ids }, datasetIds, outcomes: ran("r1", "r2", "f1") })).toEqual([]);
  });

  it("fails the run on any control harness error", () => {
    const r = buildReport({ outcomes: ran("r1"), mode: "fixtures", generatedAt: "x", controlErrors: ["Harness error: x"] });
    const d = exitDecision(r, null, { enforceGates: false });
    expect(d.code).toBe(1);
    expect(d.reasons).toContain("Harness error: x");
  });

  it("treats a control present in the stored report and absent now as a regression", () => {
    const withControl = buildReport({ outcomes: ran("r1", "r2"), mode: "fixtures", generatedAt: "x", control: ids });
    const without = buildReport({ outcomes: ran("r1", "r2"), mode: "fixtures", generatedAt: "x", control: null });
    expect(withControl.positiveControl).not.toBeNull();
    expect(regressions(without, withControl).join(" ")).toMatch(/positive control was in the stored report/);
    // Not acceptable as a new baseline.
    expect(exitDecision(without, withControl, { enforceGates: false, acceptBaseline: true }).code).toBe(1);
  });
});

describe("--accept-baseline (ruling R40)", () => {
  const cat = (category: CiteCheckOutcome["category"], hits: number, total: number, hit: Partial<CiteCheckOutcome>, miss: Partial<CiteCheckOutcome>) =>
    Array.from({ length: total }, (_, i) => o(category, "unverified", i < hits ? hit : miss));
  const fabs = (caught: number, total = 10) => cat("fabricated", caught, total, {}, { actualBadge: "caution" });
  const misq = (caught: number, total = 10) => cat("misquote", caught, total, { diffCorrect: true }, { diffCorrect: false });

  it("never accepts a drop in fabricated recall over the same counted cases", () => {
    const d = exitDecision(report(fabs(5)), report(fabs(10)), { enforceGates: false, acceptBaseline: true });
    expect(d.code).toBe(1);
    expect(d.accepted).toEqual([]);
    expect(d.reasons.join(" ")).toMatch(/can't be accepted/);
  });

  it("never accepts a drop in misquote recall over the same counted cases", () => {
    expect(exitDecision(report(misq(5)), report(misq(10)), { enforceGates: false, acceptBaseline: true }).code).toBe(1);
  });

  it("may accept a recall drop when the counted cases changed (a dataset change)", () => {
    const d = exitDecision(report(fabs(5, 12)), report(fabs(10)), { enforceGates: false, acceptBaseline: true });
    expect(d.code).toBe(0);
    expect(d.accepted.join(" ")).toMatch(/regressed/);
  });

  it("may accept other gate moves, e.g. fewer counted cases", () => {
    const d = exitDecision(report(fabs(9, 9)), report(fabs(10)), { enforceGates: false, acceptBaseline: true });
    expect(d).toMatchObject({ code: 0 });
    expect(d.accepted.join(" ")).toMatch(/fewer cases: 10 → 9/);
  });

  it("accepts nothing when the run fails for another reason", () => {
    const current = report([...fabs(9, 9), o("fabricated", "verified")]);
    const d = exitDecision(current, report(fabs(20, 20)), { enforceGates: false, acceptBaseline: true });
    expect(d.code).toBe(1);
    expect(d.accepted).toEqual([]);
  });

  it("records every accepted move, dated, in latest.json and under its own heading in latest.md", () => {
    const stored = report(fabs(10));
    stored.acceptedBaseline = ["2026-12-05: earlier change"];
    const current = report(fabs(9, 9));
    const d = exitDecision(current, stored, { enforceGates: false, acceptBaseline: true });
    current.acceptedBaseline = acceptedBaselineRecord(stored, d.accepted, "2026-12-06");
    expect(current.acceptedBaseline).toEqual([
      "2026-12-05: earlier change",
      "2026-12-06: Fabricated citations shown green is measured over fewer cases: 10 → 9",
      "2026-12-06: Fabricated citations caught (red) is measured over fewer cases: 10 → 9",
    ]);
    const md = renderMarkdown(current, { sections: [] });
    expect(md).toMatch(/## Accepted baseline changes/);
    expect(md).toMatch(/- 2026-12-06: Fabricated citations caught \(red\) is measured over fewer cases/);
    // Carried forward unchanged on a later run with nothing new to accept.
    expect(acceptedBaselineRecord(current, [], "2026-12-07")).toEqual(current.acceptedBaseline);
  });
});

describe("stopped runs", () => {
  it("exit 1 when a run stopped early", () => {
    const r = buildReport({ outcomes: [o("real", "verified")], mode: "live", generatedAt: "x", stoppedEarly: "budget reached; 3 case(s) not run" });
    const d = exitDecision(r, null, { enforceGates: false });
    expect(d.code).toBe(1);
    expect(d.reasons.join(" ")).toMatch(/stopped early: budget reached/);
  });
});

describe("dataset rules", () => {
  const base = {
    id: "a",
    source: "s",
    category: "real",
    labelBasis: "source_record",
    citation: "Brown v. Board of Education, 347 U.S. 483 (1954)",
    expectedBadge: "verified",
  };

  it("requires a reviewer on a reviewed case", () => {
    expect(CiteCheckCaseSchema.safeParse({ ...base, reviewed: true }).success).toBe(false);
    expect(CiteCheckCaseSchema.safeParse({ ...base, reviewed: true, reviewer: "construction-verified:x" }).success).toBe(true);
    expect(CiteCheckCaseSchema.safeParse({ ...base, reviewed: false }).success).toBe(true);
  });

  it("reports an id used in two dataset files", () => {
    const errs = crossFileDuplicates([
      { file: "a.jsonl", cases: [{ id: "x" }, { id: "y" }], errors: [] },
      { file: "b.jsonl", cases: [{ id: "x" }], errors: [] },
    ]);
    expect(errs).toEqual(["b.jsonl: duplicate id x (also in a.jsonl)"]);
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

describe("scoreOutcome (the live report's per-case score, from the gate definitions)", async () => {
  const { scoreOutcome } = await import("./metrics");
  const o = (over: Partial<CiteCheckOutcome>): CiteCheckOutcome =>
    ({ caseId: "x", category: "real", expectedBadge: "verified", actualBadge: "verified", counted: true, provisional: false, ...over }) as CiteCheckOutcome;

  it("needs the treatment check itself to flag an overruled case: an amber badge from anything else is wrong", () => {
    expect(scoreOutcome(o({ category: "negative_treatment", expectedBadge: "caution", actualBadge: "caution", checks: { treatment: "warn" } }))).toBe(true);
    expect(scoreOutcome(o({ category: "negative_treatment", expectedBadge: "caution", actualBadge: "caution", checks: { treatment: "uncertain" } }))).toBe(false);
  });

  it("needs a correct diff for a misquote, and the metadata check for wrong metadata", () => {
    expect(scoreOutcome(o({ category: "misquote", expectedBadge: "unverified", actualBadge: "unverified", diffCorrect: false }))).toBe(false);
    expect(scoreOutcome(o({ category: "misquote", expectedBadge: "unverified", actualBadge: "unverified", diffCorrect: true }))).toBe(true);
    expect(scoreOutcome(o({ category: "wrong_metadata", expectedBadge: "unverified", actualBadge: "unverified", checks: { existence: "fail" } }))).toBe(false);
  });

  it("scores fabricated as caught when red, and real as right unless shown red", () => {
    expect(scoreOutcome(o({ category: "fabricated", expectedBadge: "unverified", actualBadge: "unverified" }))).toBe(true);
    expect(scoreOutcome(o({ category: "real", actualBadge: "unverified" }))).toBe(false);
    expect(scoreOutcome(o({ category: "real", actualBadge: "verified" }))).toBe(true);
  });
});
