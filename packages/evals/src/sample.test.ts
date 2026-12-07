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
];

describe("balancedSample", () => {
  it("takes reviewed cases only, spread evenly across categories, giving what a small category lacks to the others", () => {
    const s = balancedSample(pool, 10);
    expect(s).toHaveLength(10);
    expect(s.every((c) => c.reviewed)).toBe(true);
    const counts = sampleCounts(s);
    expect(counts.negative_treatment).toBe(2);
    expect(counts.fabricated! + counts.real!).toBe(8);
    expect(Math.abs(counts.fabricated! - counts.real!)).toBeLessThanOrEqual(1);
  });

  it("spreads a category across its expected outcomes", () => {
    const real = balancedSample(pool, 30).filter((c) => c.category === "real");
    const verified = real.filter((c) => c.expectedBadge === "verified").length;
    expect(Math.abs(verified - (real.length - verified))).toBeLessThanOrEqual(1);
  });

  it("is deterministic for a given N and seed, and a different seed picks differently", () => {
    const ids = (seed?: string) => balancedSample(pool, 9, seed).map((c) => c.id);
    expect(ids()).toEqual(ids());
    expect(ids("a")).toEqual(ids("a"));
    expect(ids("a")).not.toEqual(ids("b"));
  });

  it("never returns more than the reviewed pool holds", () => {
    expect(balancedSample(pool, 1000)).toHaveLength(32);
  });
});

describe("selectCases", () => {
  it("keeps plain --sample N as the hash-ordered sample, and --balanced picks the balanced one", async () => {
    const { fixedSample } = await import("./datasets");
    const { parseSelection, selectCases } = await import("./sample");
    expect(selectCases(pool, parseSelection(["--sample", "5"])).map((c) => c.id)).toEqual(fixedSample(pool, 5).map((c) => c.id));
    expect(selectCases(pool, parseSelection(["--sample", "5", "--balanced", "--seed", "x"])).map((c) => c.id)).toEqual(
      balancedSample(pool, 5, "x").map((c) => c.id),
    );
    expect(selectCases(pool, parseSelection(["--category", "real"])).every((c) => c.category === "real")).toBe(true);
    expect(() => parseSelection(["--balanced"])).toThrow(/--sample N/);
  });
});
