import { describe, expect, it } from "vitest";
import { loadAll } from "./datasets";
import { citeCheckMetrics, evaluateGates, type CiteCheckOutcome } from "./metrics";

const o = (category: CiteCheckOutcome["category"], expected: CiteCheckOutcome["expectedBadge"], actual: CiteCheckOutcome["actualBadge"]): CiteCheckOutcome => ({
  caseId: `${category}-${Math.random()}`,
  category,
  expectedBadge: expected,
  actualBadge: actual,
});

describe("citeCheckMetrics + gates", () => {
  it("passes when fakes are caught, real cites are green and misquotes are flagged", () => {
    const m = citeCheckMetrics([
      o("fabricated", "unverified", "unverified"),
      o("real", "verified", "verified"),
      o("misquote", "unverified", "unverified"),
    ]);
    expect(evaluateGates(m).every((g) => g.passed)).toBe(true);
  });

  it("fails hard on a single fake shown green", () => {
    const m = citeCheckMetrics([o("fabricated", "unverified", "verified"), o("real", "verified", "verified"), o("misquote", "unverified", "caution")]);
    expect(m.fabricatedShownGreen).toBe(1);
    const gate = evaluateGates(m).find((g) => g.gate === "fabricatedShownGreen");
    expect(gate?.passed).toBe(false);
  });

  it("fails a gate that has no data (you cannot pass an exam you did not take)", () => {
    const gates = evaluateGates(citeCheckMetrics([o("real", "verified", "verified")]));
    expect(gates.find((g) => g.gate === "fabricatedRecall")?.passed).toBe(false);
  });
});

describe("seed datasets", () => {
  it("are all valid", () => {
    const { citeCheck, behavior } = loadAll();
    for (const d of [...citeCheck, ...behavior]) expect(d.errors).toEqual([]);
    expect(citeCheck.flatMap((d) => d.cases).length).toBeGreaterThan(0);
    expect(behavior.flatMap((d) => d.cases).length).toBeGreaterThan(0);
  });
});
