import { describe, expect, it } from "vitest";
import { balancedSample, sampleCounts } from "./sample";
import type { CiteCheckCase } from "./schema";

const mk = (id: string, category: CiteCheckCase["category"], expectedBadge: CiteCheckCase["expectedBadge"], over: Partial<CiteCheckCase> = {}): CiteCheckCase => ({
  id,
  source: "t",
  reviewed: true,
  reviewer: "construction-verified:test",
  labelBasis: "constructed",
  category,
  citation: "1 U.S. 1",
  expectedBadge,
  ...over,
});

const pool: CiteCheckCase[] = [
  ...Array.from({ length: 10 }, (_, i) => mk(`fab-${i}`, "fabricated", "unverified")),
  ...Array.from({ length: 10 }, (_, i) => mk(`real-v-${i}`, "real", "verified", { labelBasis: "source_record" })),
  ...Array.from({ length: 10 }, (_, i) => mk(`real-o-${i}`, "real", "out_of_coverage", { labelBasis: "source_record" })),
  ...Array.from({ length: 2 }, (_, i) => mk(`neg-${i}`, "negative_treatment", "caution", { labelBasis: "official_table" })),
  ...Array.from({ length: 5 }, (_, i) => mk(`unrev-${i}`, "misquote", "unverified", { reviewed: false, reviewer: undefined })),
  ...Array.from({ length: 6 }, (_, i) => mk(`prov-${i}`, "unsupported_proposition", "unverified")),
];
const reviewedPool = 32;

describe("balancedSample", () => {
  it("takes reviewed cases only, spread evenly across categories, giving what a small category lacks to the others", () => {
    const s = balancedSample(pool, 10, undefined, 0);
    expect(s).toHaveLength(10);
    expect(s.every((c) => c.reviewed)).toBe(true);
    const counts = sampleCounts(s);
    expect(counts.negative_treatment).toBe(2);
    expect(counts.fabricated! + counts.real!).toBe(8);
    expect(Math.abs(counts.fabricated! - counts.real!)).toBeLessThanOrEqual(1);
  });

  it("spreads a category across its expected outcomes", () => {
    const real = balancedSample(pool, 30, undefined, 0).filter((c) => c.category === "real");
    const verified = real.filter((c) => c.expectedBadge === "verified").length;
    expect(Math.abs(verified - (real.length - verified))).toBeLessThanOrEqual(1);
  });

  it("is deterministic for a given N and seed, and a different seed picks differently", () => {
    const ids = (seed?: string) => balancedSample(pool, 9, seed).map((c) => c.id);
    expect(ids()).toEqual(ids());
    expect(ids("a")).toEqual(ids("a"));
    expect(ids("a")).not.toEqual(ids("b"));
  });

  it("never returns more than the reviewed pool holds, plus the provisional allowance", () => {
    expect(balancedSample(pool, 1000, undefined, 0)).toHaveLength(reviewedPool);
    expect(balancedSample(pool, 1000)).toHaveLength(reviewedPool + 2);
  });

  it("fills N with reviewed cases and at most `provisional` provisional support cases inside the total (default 2)", () => {
    const s = balancedSample(pool, 10);
    expect(s).toHaveLength(10);
    expect(s.filter((c) => c.category === "unsupported_proposition").map((c) => c.id)).toHaveLength(2);
    expect(s.filter((c) => c.category !== "unsupported_proposition")).toHaveLength(8);
    expect(balancedSample(pool, 10, undefined, 4).filter((c) => c.category === "unsupported_proposition")).toHaveLength(4);
    // Only provisional labels are added this way: never a provisional case in the reviewed part.
    expect(balancedSample(pool, 10, undefined, 0).some((c) => c.category === "unsupported_proposition")).toBe(false);
  });
});

describe("selectCases", () => {
  it("keeps plain --sample N as the hash-ordered sample, and --balanced picks the balanced one", async () => {
    const { fixedSample } = await import("./datasets");
    const { parseSelection, selectCases } = await import("./sample");
    expect(selectCases(pool, parseSelection(["--sample", "5"])).map((c) => c.id)).toEqual(fixedSample(pool, 5).map((c) => c.id));
    expect(selectCases(pool, parseSelection(["--sample", "5", "--balanced", "--seed", "x"])).map((c) => c.id)).toEqual(
      balancedSample(pool, 5, "x", 2).map((c) => c.id),
    );
    expect(selectCases(pool, parseSelection(["--category", "real"])).every((c) => c.category === "real")).toBe(true);
    expect(() => parseSelection(["--balanced"])).toThrow(/--sample N/);
    expect(parseSelection(["--sample", "20", "--balanced"]).provisional).toBe(2);
    expect(parseSelection(["--sample", "20", "--balanced", "--provisional", "0"]).provisional).toBe(0);
    expect(selectCases(pool, parseSelection(["--sample", "5", "--balanced", "--seed", "x", "--provisional", "1"])).map((c) => c.id)).toEqual(
      balancedSample(pool, 5, "x", 1).map((c) => c.id),
    );
  });
});

describe("describeSample", () => {
  it("prints the reviewed group and the provisional group apart, each with its counts and ids", async () => {
    const { describeSample } = await import("./sample");
    const text = describeSample(balancedSample(pool, 10)).join("\n");
    expect(text).toMatch(/^Reviewed: 8 cases /m);
    expect(text).toMatch(/^Provisional labels \(shown for reading, not counted\): 2 cases/m);
    expect(text).toContain("prov-");
  });
});

describe("spend:estimate prices the sample the preflight checks", () => {
  it("--sample N --balanced selects the same cases as the preflight; with no --sample, 100 cases in hash order", async () => {
    const { estimateSelection, parseSelection } = await import("./sample");
    const args = ["--sample", "20", "--balanced", "--citations", "8"];
    expect(estimateSelection(args)).toEqual(parseSelection(args));
    expect(estimateSelection(["--citations", "8"])).toEqual({ sample: 100 });
  });
});
