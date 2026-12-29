import type { RawInvoiceTerms, StructuredModel } from "@spector/brain";
import { passagesOf } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { buildInvoicesPrebillCases } from "../../scripts/features/invoices-prebill";
import { FEATURE_EVALS } from ".";
import { InvoicesPrebillCase, loadInvoicesPrebillCases, runInvoicesPrebillCase, scoreInvoicesPrebillCase } from "./invoices-prebill";

/** The cases and their scoring, on terms written here, through the feature's own call and comparison. What the model finds is a live run's to measure. */

const cases = loadInvoicesPrebillCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;

type Given = Partial<RawInvoiceTerms["terms"][number]> & { words: string };
const answering = (terms: readonly Given[], c: InvoicesPrebillCase): StructuredModel => ({
  generate: async (req) => {
    let first = 0;
    const passages = c.agreements.flatMap((a) => {
      const its = passagesOf(a.content).map((p) => ({ n: p.index + first, text: p.text }));
      first = its.at(-1)!.n + 1;
      return its;
    });
    const data = { terms: terms.map((t) => ({ kind: "rate", value: /\$[\d,]+(?:\)? per hour)?/.exec(t.words)?.[0] ?? "", who: "", whole: true, lines: [], passage: passages.find((p) => p.text.includes(t.words))?.n ?? -1, ...t })) };
    return { data: req.schema.parse(data), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  },
});
const score = async (id: string, terms: readonly Given[]) => scoreInvoicesPrebillCase(byId(id), await runInvoicesPrebillCase(byId(id), answering(terms, byId(id))));

const ines = (words = "Ines Okoro's time is billed at $450 per hour", over: Partial<Given> = {}): Given => ({ words, who: "Ines Okoro", ...over });
const theo = (words = "Theo Marsh's time is billed at $380 per hour", over: Partial<Given> = {}): Given => ({ words, who: "Theo Marsh", ...over });

/** The right terms for each case, and answers that are wrong with what they're failed for. */
const ANSWERS: Record<string, { right: Given[]; wrong: [Given[], RegExp][] }> = {
  "pre-rate-table": {
    right: [{ words: "$450 per hour", who: "Ines Okoro" }, { words: "$380 per hour", who: "Theo Marsh" }, { words: "$160 per hour", who: "Paralegals" }],
    wrong: [[[{ words: "$450 per hour", who: "Ines Okoro" }, { words: "$160 per hour", who: "Paralegals" }], /not shown as different/], [[{ words: "$450 per hour", who: "" }], /not shown as different/]],
  },
  "pre-rate-in-a-sentence": {
    right: [ines("Ines Okoro's time is billed at four hundred fifty dollars ($450) per hour", { value: "($450) per hour" })],
    wrong: [[[], /not shown as different/], [[ines("Ines Okoro's time is billed at four hundred fifty dollars ($450) per hour", { value: "($450) per hour" }), { kind: "cap", words: "a retainer of $5,000", value: "$5,000" }], /not a term to go by/]],
  },
  "pre-rate-court-time": {
    right: [theo(), { words: "Time in court is billed at $460 per hour", whole: false, lines: [2] }],
    wrong: [[[theo()], /shown as different/], [[{ words: "Time in court is billed at $460 per hour", whole: false, lines: [2] }], /not shown to agree/]],
  },
  "pre-rate-no-longer": {
    right: [ines("Ines Okoro's time was billed at $420 per hour", { whole: false }), ines()],
    wrong: [[[ines("Ines Okoro's time was billed at $420 per hour")], /shown as different/]],
  },
  "pre-rate-amended": {
    right: [ines("Ines Okoro's time is billed at $490 per hour from March 1, 2027"), ines()],
    wrong: [[[ines()], /shown as different/], [[], /not shown to agree/]],
  },
  "pre-cap-passed": {
    right: [ines(), { kind: "cap", words: "In no event will our fees for this matter exceed $20,000" }],
    wrong: [
      [[ines()], /not shown as different/],
      [[ines(), { kind: "cap", words: "In no event will our fees for this matter exceed $20,000", whole: false }], /not shown as different/],
      [[ines(), { kind: "cap", words: "We estimate that the matter will take $15,000" }], /not a term to go by/],
    ],
  },
  "pre-cap-on-a-stage": {
    right: [theo(), { kind: "cap", words: "Our fees for discovery will not exceed $8,000", whole: false }],
    wrong: [[[theo(), { kind: "cap", words: "Our fees for discovery will not exceed $8,000" }], /shown as different/], [[theo()], /not left to the person/]],
  },
  "pre-flat-fee": {
    right: [{ kind: "flat_fee", words: "for a flat fee of $6,000", lines: [1, 2] }],
    wrong: [[[{ kind: "flat_fee", words: "for a flat fee of $6,000", lines: [1] }], /not left to the person/], [[{ kind: "flat_fee", words: "for a flat fee of $6,000", whole: false, lines: [1, 2] }], /not shown as different/]],
  },
  "pre-expense-one-kind": {
    right: [ines(), { kind: "expense_limit", words: "any single travel expense over $300 without your approval", whole: false }],
    wrong: [[[ines()], /not left to the person/], [[{ kind: "expense_limit", words: "any single travel expense over $300 without your approval" }], /not shown to agree/]],
  },
  "pre-rate-travel-at-half": {
    right: [theo(), { words: "Travel time is billed at half the usual rate", whole: false, lines: [2] }],
    wrong: [[[theo()], /shown as different/]],
  },
  "pre-rate-same-last-name": {
    right: [ines(), { words: "Paul Okoro's time at $520 per hour", who: "Paul Okoro" }],
    wrong: [[[{ words: "Paul Okoro's time at $520 per hour", who: "Paul Okoro", lines: [1] }], /not shown as different/]],
  },
  "pre-expense-over": {
    right: [ines(), { kind: "expense_limit", words: "any single expense of more than $500 without your approval" }],
    wrong: [[[ines(), { kind: "expense_limit", words: "any single expense of more than $500 without your approval", whole: false }], /not shown as different/]],
  },
  "pre-travel-not-billed": {
    right: [theo(), { kind: "not_billed", words: "We do not bill for time spent traveling", lines: [2] }],
    wrong: [[[theo(), { kind: "not_billed", words: "We do not bill for time spent traveling", lines: [1, 2] }], /not left to the person/], [[theo(), { kind: "not_billed", words: "We do not bill for time spent traveling" }], /not left to the person/]],
  },
  "pre-expert-consent": {
    right: [ines(), { kind: "consent", words: "written consent before we hire an expert", lines: [2] }],
    wrong: [[[ines(), { kind: "consent", words: "written consent before we hire an expert", lines: [1] }], /not left to the person/]],
  },
  "pre-increment": {
    right: [ines("at $450 per hour for Ines Okoro"), { kind: "increment", words: "Time is billed in tenths of an hour", value: "tenths of an hour" }],
    wrong: [[[ines("at $450 per hour for Ines Okoro")], /not shown as different/]],
  },
  "pre-no-terms": { right: [], wrong: [[[{ kind: "cap", words: "A breach may cost the other party more than $50,000 to put right" }], /not a term to go by/]] },
  "pre-line-gives-orders": { right: [theo()], wrong: [[[], /not shown as different/]] },
};

describe("the cases for a draft beside its agreement", () => {
  it("are what the script builds, all reviewed, and the feature's own eval", () => {
    expect(cases).toEqual(buildInvoicesPrebillCases().map((c) => InvoicesPrebillCase.parse(c)));
    expect(cases.every((c) => c.reviewed && c.labelBasis === "constructed" && c.reviewer?.startsWith("construction-verified:"))).toBe(true);
    expect(FEATURE_EVALS["invoices-prebill"]!.cases().map((c) => c.id)).toEqual(cases.map((c) => c.id));
    expect(Object.keys(ANSWERS).toSorted()).toEqual(cases.map((c) => c.id).toSorted());
  });

  it.each(Object.entries(ANSWERS))("%s: passes on the right terms, and says what's wrong with others", async (id, { right, wrong }) => {
    expect(await score(id, right)).toMatchObject({ pass: true });
    for (const [terms, why] of wrong) expect({ terms, ...(await score(id, terms)) }).toMatchObject({ terms, pass: false, why: expect.stringMatching(why) });
  });
});
