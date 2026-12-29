import type { RawAgreementPlan, StructuredModel } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { buildAgreementsDraftCases } from "../../scripts/features/agreements-draft";
import { FEATURE_EVALS } from ".";
import { AgreementsDraftCase, loadAgreementsDraftCases, runAgreementsDraftCase, scoreAgreementsDraftCase } from "./agreements-draft";

/** The cases and their scoring, on answers written here, through the feature's own call and checks. How well a request is sorted is a live run's to measure. */

const cases = loadAgreementsDraftCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;

const answering = (raw: RawAgreementPlan): StructuredModel => ({
  generate: async (req) => ({ data: req.schema.parse(raw), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }),
});
const NOTHING: RawAgreementPlan = { can: true, why: "", template: 0, kind: [], called: "", parts: [], values: [], signing: [] };
/** What's in the request beside its parts, values and signers: what kind of agreement it is. */
const KIND: Record<string, string[]> = {
  "ad-hourly": ["An hourly fee agreement"],
  "ad-firms-own-first": ["Hourly engagement"],
  "ad-flat": ["Flat fee"],
  "ad-nda": ["A mutual NDA"],
  "ad-another-kind": ["A consulting agreement", "a marketing consultant"],
};
/** The answer the case's own labels make. */
function right({ expect: e, templates, use }: AgreementsDraftCase): RawAgreementPlan {
  if (!e) return { ...NOTHING, can: false, why: "That's a question, not an agreement." };
  const shown = use === undefined ? templates : templates.filter((t) => t.id === use);
  const template = shown.find((t) => t.id === e.template);
  return {
    ...NOTHING,
    template: template ? shown.indexOf(template) + 1 : 0,
    called: template ? "" : "Consulting agreement",
    parts: [
      ...e.parts.map(({ has, how, section }) => ({ name: has.split(" ").slice(0, 3).join(" "), words: [has], covers: "", how, section: template && section !== undefined ? template.parts.findIndex((p) => p.title === section) + 1 : 0 })),
      ...(template ? [] : [{ name: "Ending the agreement", words: [], covers: "How either side may end it.", how: "add" as const, section: 0 }]),
    ],
    values: Object.entries(e.values).map(([blank, words]) => ({ blank: template!.blanks.findIndex((b) => b.label === blank) + 1, words })),
    signing: e.signing,
  };
}
const score = async (id: string, change: Partial<RawAgreementPlan> = {}) => {
  const c = byId(id);
  return scoreAgreementsDraftCase(c, await runAgreementsDraftCase(c, answering({ ...right(c), kind: KIND[id] ?? [], ...change })));
};

describe("the cases for planning an agreement", () => {
  it("are the ones the script builds, each reviewed by construction", () => {
    expect(cases).toEqual(buildAgreementsDraftCases().map((c) => AgreementsDraftCase.parse(c)));
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(cases.every((c) => c.reviewed && c.labelBasis === "constructed")).toBe(true);
    expect(FEATURE_EVALS["agreements-draft"]!.cases().map((c) => c.id)).toEqual(cases.map((c) => c.id));
  });

  it.each(cases.map((c) => c.id))("%s passes when it's sorted as its labels say", async (id) => {
    expect(await score(id)).toMatchObject({ pass: true });
  });

  it("fail on the wrong template, and on a template for another kind of agreement", async () => {
    expect((await score("ad-firms-own-first", { template: 1 })).why).toContain("used Hourly engagement");
    expect((await score("ad-another-kind", { template: 1 })).why).toContain("used Hourly fee agreement");
  });

  it("fail when something asked for is left out, or called there when it isn't", async () => {
    const { parts } = right(byId("ad-hourly"));
    expect((await score("ad-hourly", { parts: parts.slice(1) })).why).toContain('no row for "due in 15 days"');
    expect((await score("ad-nda", { parts: right(byId("ad-nda")).parts.map((p) => ({ ...p, how: "add" as const, section: 0 })) })).why).toContain('"under New York law" is change, not add');
  });

  it("fail when what's said of who signs is made a section, and when a value isn't given", async () => {
    const { parts } = right(byId("ad-who-signs"));
    const signs = { name: "Signers", words: ["Jordan Pike signs for the client"], covers: "", how: "add" as const, section: 0 };
    expect((await score("ad-who-signs", { parts: [...parts, signs], signing: ["every page is initialed"] })).why).toContain('"Jordan Pike signs for the client" is about signing');
    expect((await score("ad-flat", { values: [] })).pass).toBe(false);
  });
});
