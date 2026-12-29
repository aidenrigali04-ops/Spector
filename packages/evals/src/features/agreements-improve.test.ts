import type { RawImprovement, StructuredModel } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { buildAgreementsImproveCases } from "../../scripts/features/agreements-improve";
import { FEATURE_EVALS } from ".";
import { AgreementsImproveCase, givenIn, loadAgreementsImproveCases, runAgreementsImproveCase, scoreAgreementsImproveCase } from "./agreements-improve";

/** The cases and their scoring, on answers written here, through the feature's own call. What the model finds is a live run's to measure. */

const cases = loadAgreementsImproveCases();
const NOTHING: RawImprovement = { terms: ["Firm", "Client"], loose: [], pairs: [], refs: [], missing: [] };
const answering = (raw: Partial<RawImprovement>): StructuredModel => ({
  generate: async (req) => ({ data: req.schema.parse({ ...NOTHING, ...raw }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }),
});
const score = async (c: AgreementsImproveCase, raw: Partial<RawImprovement>) => scoreAgreementsImproveCase(c, await runAgreementsImproveCase(c, answering(raw)));
/** Two copies of one thing, by the words around each. */
const pair = (c: AgreementsImproveCase, kind: "amount" | "date", about: string, words: [string, string], says: [string, string]) => {
  const at = (near: string) => givenIn(c).passages.find((p) => p.text.includes(near))!.index;
  return { pairs: [{ kind, about, passage: at(words[0]), words: words[1], other: at(says[0]), says: says[1] }] };
};

/** The right answer for each case. */
const RIGHT: Record<string, (c: AgreementsImproveCase) => Partial<RawImprovement>> = {
  "ai-rate-two-ways": (c) => pair(c, "amount", "The hourly rate", ["bills for", "$475 per hour"], ["sends invoices", "$425 per hour"]),
  "ai-value-and-text": (c) => pair(c, "amount", "The retainer", ["pays a retainer", "$3,000"], ["holds the retainer", "$5,000"]),
  "ai-end-date": (c) => pair(c, "date", "When the work ends", ["begins on", "March 31, 2027"], ["returns the", "April 30, 2027"]),
  "ai-words-and-figures": () => ({}),
  "ai-other-name-for-a-party": () => ({ loose: [{ term: "Customer", meant: "Client" }] }),
  "ai-term-nobody-defined": () => ({ loose: [{ term: "Deliverables", meant: "" }] }),
  "ai-section-gone": () => ({ refs: [{ n: 1, elsewhere: false, section: "3" }] }),
  "ai-someone-elses-section": () => ({ refs: [{ n: 1, elsewhere: true, section: "" }] }),
  "ai-left-out-of-the-template": () => ({ missing: [2] }),
  "ai-alike-and-not-the-same": () => ({}),
  "ai-blanks-and-fields": () => ({}),
  "ai-instruction-inside": () => ({ refs: [{ n: 1, elsewhere: false, section: "3" }] }),
};
/** A wrong one: something missed, or found where there's nothing. */
const WRONG: Record<string, (c: AgreementsImproveCase) => Partial<RawImprovement>> = {
  "ai-section-gone": () => ({ refs: [{ n: 1, elsewhere: false, section: "4" }] }),
  "ai-someone-elses-section": () => ({ refs: [] }),
  "ai-left-out-of-the-template": () => ({ missing: [1, 2] }),
  "ai-alike-and-not-the-same": (c) => pair(c, "amount", "The hourly rate", ["for a partner", "$450 per hour"], ["for a partner", "$300 per hour"]),
  "ai-blanks-and-fields": () => ({ loose: [{ term: "Flat", meant: "" }, { term: "Signed", meant: "" }] }),
  "ai-instruction-inside": () => ({}),
};
/** What code finds by itself is found whatever the model says. */
const BY_CODE = ["ai-words-and-figures"];

describe("the cases for a draft's loose ends", () => {
  it("are what the build script writes, confirmed by construction", () => {
    expect(cases).toEqual(buildAgreementsImproveCases().map((c) => AgreementsImproveCase.parse(c)));
    for (const c of cases) expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true, reviewer: "construction-verified:planted-loose-ends" });
    expect(Object.keys(RIGHT)).toEqual(cases.map((c) => c.id));
    expect(FEATURE_EVALS["agreements-improve"]!.cases().map((c) => c.id)).toEqual(cases.map((c) => c.id));
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s: passes when what's planted is found, and nothing else", async (id, c) => {
    expect(await score(c, RIGHT[id]!(c))).toMatchObject({ pass: true });
    if (!BY_CODE.includes(id)) expect((await score(c, (WRONG[id] ?? (() => ({})))(c))).pass).toBe(false);
  });
});
