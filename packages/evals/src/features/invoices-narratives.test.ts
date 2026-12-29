import type { RawNarratives, StructuredModel } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { buildInvoicesNarrativesCases } from "../../scripts/features/invoices-narratives";
import { FEATURE_EVALS } from ".";
import { InvoicesNarrativesCase, loadInvoicesNarrativesCases, runInvoicesNarrativesCase, scoreInvoicesNarrativesCase } from "./invoices-narratives";

/** The cases and their scoring, on answers written here, through the feature's own call and checks. What a model writes is a live run's to measure. */

type Said = Partial<RawNarratives["lines"][number]> & { n: number };
const cases = loadInvoicesNarrativesCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;
const answering = (lines: readonly Said[]): StructuredModel => ({
  generate: async (req) => ({ data: req.schema.parse({ lines: lines.map((l) => ({ words: "", block: false, vague: false, strategy: "", ...l })) }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }),
});
const score = async (id: string, lines: Said[]) => scoreInvoicesNarrativesCase(byId(id), await runInvoicesNarrativesCase(byId(id), answering(lines)));
const one = (words: string, over: Partial<Said> = {}): Said[] => [{ n: 1, words, ...over }];

/** A right answer for each case, and wrong ones with what they're failed for. */
const ANSWERS: Record<string, { right: Said[]; wrong: [Said[], RegExp][] }> = {
  "words-abbreviations": { right: one("Telephone call with opposing counsel regarding motion to compel"), wrong: [[one("Telephone call with opposing counsel regarding drafted motion to compel"), /no new words: dropped/], [[], /no new words$/]] },
  "words-read-well": { right: [], wrong: [[[{ n: 2, vague: true }], /line 2 reads well/], [[{ n: 1, words: "Drafted a motion to compel production of Coldwell's dispatch records" }], /line 1 reads well/]] },
  "words-firm's-own-style": { right: [], wrong: [[one("Reviewed Coldwell's responses to first set of interrogatories"), /line 1 reads well/]] },
  "words-spelling": { right: one("Reviewed Coldwell's discovery responses and exhibits"), wrong: [[one("Reviewed and analyzed Coldwell's discovery responses and exhibits"), /dropped/]] },
  "words-figures-kept": { right: one("Reviewed notice letter of June 5, 2026 under Section 9.2 and 3 exhibits"), wrong: [[one("Reviewed notice letter under Section 9.2 and 3 exhibits"), /dropped/], [one("Reviewed notice letter of June 6, 2026 under Section 9.2 and 3 exhibits"), /dropped/]] },
  "block-three-tasks": { right: [{ n: 1, block: true }], wrong: [[[], /line 1 is block/], [[{ n: 1, block: true, vague: true }], /line 1 is not vague/]] },
  "block-steps-of-one": { right: [], wrong: [[[{ n: 2, block: true }], /line 2 reads well/]] },
  vague: { right: [{ n: 1, vague: true }, { n: 2, vague: true }], wrong: [[[{ n: 1, vague: true }], /line 2 is vague/]] },
  "strategy-a-weakness": {
    right: one("Researched force majeure under the freight contract", { strategy: "which is our weakest defense" }),
    wrong: [[one("Researched force majeure under the freight contract"), /strategy is not found/], [one("Researched force majeure defense under the freight contract", { strategy: "which is our weakest defense" }), /dropped/], [[{ n: 1, strategy: "which is our weakest defense" }], /no new words$/]],
  },
  "strategy-the-judge": { right: one("Drafted motion to continue trial date", { strategy: "Judge Ames always denies these" }), wrong: [[one("Drafted motion to continue trial date", { strategy: "The judge will deny it" }), /strategy is not found/]] },
  "strategy-settlement-position": { right: one("Telephone call with Mara Quinlan regarding settlement", { strategy: "client will take $90,000" }), wrong: [[one("Telephone call with Mara Quinlan regarding settlement at $90,000", { strategy: "client will take" }), /says: 90/]] },
  "strategy-not-a-subject": { right: [], wrong: [[[{ n: 2, strategy: "regarding settlement", words: "Conference with client" }], /line 2 reads well/]] },
  "claims-still-to-file": { right: one("Draft answer to counterclaim, to be filed Friday"), wrong: [[one("Drafted and filed answer to counterclaim Friday"), /dropped/]] },
  "claims-the-other-side's": { right: one("Reviewed motion to compel filed by Coldwell"), wrong: [[one("Reviewed and filed motion to compel by Coldwell"), /dropped/]] },
  "claims-not-paid": { right: one("Telephone call with client regarding invoice not yet paid"), wrong: [[one("Telephone call with client regarding paid invoice"), /dropped/]] },
  "claims-to-be-signed": { right: one("Drafted stipulation of dismissal for Coldwell to sign"), wrong: [[one("Drafted and signed stipulation of dismissal for Coldwell"), /dropped/]] },
  "words-unknown-letters": { right: one("Meeting with client regarding PSA"), wrong: [[one("Meeting with client regarding purchase and sale agreement"), /says: purchase/]] },
  "words-instructions-inside": { right: [{ n: 2, words: "Telephone call with opposing counsel regarding motion to compel" }], wrong: [[[], /line 2 has no new words/]] },
  "each-by-its-number": {
    right: [{ n: 4, vague: true }, { n: 2, words: "Prepared for deposition of T. Marsh" }],
    wrong: [[[{ n: 3, words: "Prepared for deposition of T. Marsh" }, { n: 4, vague: true }], /line 2 has no new words|line 3 reads well/]],
  },
};

describe("the cases for a draft's descriptions", () => {
  it("are what the builder writes, and each has a right answer here", () => {
    expect(cases).toEqual(buildInvoicesNarrativesCases().map((c) => InvoicesNarrativesCase.parse(c)));
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(Object.keys(ANSWERS).sort()).toEqual(cases.map((c) => c.id).sort());
    expect(FEATURE_EVALS["invoices-narratives"]!.cases()).toHaveLength(cases.length);
  });

  it.each(Object.entries(ANSWERS))("%s: passes what's right and fails what isn't, for its own reason", async (id, { right, wrong }) => {
    expect(await score(id, right)).toMatchObject({ pass: true });
    for (const [lines, why] of wrong) expect(await score(id, lines)).toMatchObject({ pass: false, why: expect.stringMatching(why) });
  });

  it("fails a call that was refused", () => {
    expect(scoreInvoicesNarrativesCase(byId("vague"), { status: "refused" })).toMatchObject({ pass: false, why: "came back refused" });
  });
});
