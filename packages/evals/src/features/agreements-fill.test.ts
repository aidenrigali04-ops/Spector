import type { StructuredModel } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { buildAgreementsFillCases } from "../../scripts/features/agreements-fill";
import { FEATURE_EVALS } from ".";
import { AgreementsFillCase, askedOf, loadAgreementsFillCases, runAgreementsFillCase } from "./agreements-fill";
import { scoreDocsFillCase } from "./docs-fill";

/** The cases and their scoring, on answers written here, through the feature's own call and checks. Which record answers which blank is a live run's to measure. */

const cases = loadAgreementsFillCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;

type Fill = { blank: number; says: string; record: string };
const kindOf = (says: string) => (/\b20\d\d$/.test(says) ? "date" : /^\$/.test(says) ? "amount" : "text");
const answering = (fills: readonly Fill[], c: AgreementsFillCase): StructuredModel => ({
  generate: async (req) => {
    const from = askedOf(c).length + 1;
    const data = { fills: fills.map((f) => ({ blank: f.blank, record: from + c.records.records.findIndex((r) => r.title === f.record), says: f.says, kind: kindOf(f.says) })) };
    return { data: req.schema.parse(data), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  },
});
const right = (id: string): Fill[] => byId(id).expect.flatMap(({ values }, i) => values.map((v) => ({ blank: i + 1, says: v.text, record: v.records[0]! })));
const score = async (id: string, fills: readonly Fill[]) => scoreDocsFillCase(byId(id), await runAgreementsFillCase(byId(id), answering(fills, byId(id))));

describe("the cases for filling in an agreement", () => {
  it("are the ones the script builds, each reviewed by construction", () => {
    expect(cases).toEqual(buildAgreementsFillCases().map((c) => AgreementsFillCase.parse(c)));
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(cases.every((c) => c.reviewed && c.labelBasis === "constructed")).toBe(true);
    expect(FEATURE_EVALS["agreements-fill"]!.cases().map((c) => c.id)).toEqual(cases.map((c) => c.id));
  });

  it("ask about no signer's field", () => {
    expect(askedOf(byId("af-what-signers-fill-in")).map((b) => b.asks)).toEqual(["the day work begins"]);
  });

  it.each(cases.map((c) => c.id))("%s passes on the values it asks for, copied from the records by code", async (id) => {
    expect(await score(id, right(id))).toMatchObject({ pass: true });
  });

  it("fail when a value on file isn't given, one of two that differ included", async () => {
    for (const c of cases.filter((x) => x.expect.some((e) => e.values.length))) expect(await score(c.id, right(c.id).slice(1))).toMatchObject({ pass: false, why: expect.stringContaining("on file, and not given") as string });
  });

  it("fail when a blank gets another agreement's terms, or another payment", async () => {
    const also = async (id: string, fill: Fill) => (await score(id, [...right(id), fill])).why;
    expect(await also("af-another-matters-terms", { blank: 3, says: "$2,500", record: "Engagement letter: Dockside permits" })).toContain("not what goes there");
    expect(await also("af-what-an-invoice-charged", { blank: 1, says: "$425 per hour", record: "Invoice 2025-0044" })).toContain("not what goes there");
    expect(await also("af-this-work-not-the-other", { blank: 1, says: "$2,500", record: "Engagement letter: Dockside permits" })).toContain("not what goes there");
    expect(await also("af-not-the-same-payment", { blank: 1, says: "$28,400", record: "Letter of intent: 12 Pier Road" })).toContain("not what goes there");
  });
});
