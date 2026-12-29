import type { StructuredModel } from "@spector/brain";
import { blanksIn } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { buildDocsFillCases } from "../../scripts/features/docs-fill";
import { FEATURE_EVALS } from ".";
import { DocsFillCase, loadDocsFillCases, runDocsFillCase, scoreDocsFillCase } from "./docs-fill";

/** The cases and their scoring, on answers written here, through the feature's own call and checks. Which record answers which blank is a live run's to measure. */

const cases = loadDocsFillCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;

type Fill = { blank: number; says: string; record: string; kind?: string };
const kindOf = (says: string) => (/\d [AP]M$/.test(says) ? "time" : /\b20\d\d$/.test(says) ? "date" : /^\$/.test(says) ? "amount" : "text");
const answering = (fills: readonly Fill[], c: DocsFillCase): StructuredModel => ({
  generate: async (req) => {
    const from = blanksIn(c.content).blanks.length + 1;
    const data = { fills: fills.map((f) => ({ blank: f.blank, record: from + c.records.records.findIndex((r) => r.title === f.record), says: f.says, kind: f.kind ?? kindOf(f.says) })) };
    return { data: req.schema.parse(data), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  },
});
const right = (id: string): Fill[] => byId(id).expect.flatMap(({ values }, i) => values.map((v) => ({ blank: i + 1, says: v.text, record: v.records[0]! })));
const score = async (id: string, fills: readonly Fill[]) => scoreDocsFillCase(byId(id), await runDocsFillCase(byId(id), answering(fills, byId(id))));

describe("Smart fill's cases", () => {
  it("are the ones the script builds, each reviewed by construction", () => {
    expect(cases).toEqual(buildDocsFillCases().map((c) => DocsFillCase.parse(c)));
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(cases.every((c) => c.reviewed && c.labelBasis === "constructed")).toBe(true);
    expect(FEATURE_EVALS["docs-fill"]!.cases()).toHaveLength(13);
  });

  it.each(cases.map((c) => c.id))("%s passes on the values it asks for, copied from the records by code", async (id) => {
    expect(await score(id, right(id))).toMatchObject({ pass: true });
  });

  it("fail when a value on file isn't given, one of two that differ included", async () => {
    for (const c of cases.filter((x) => x.expect.some((e) => e.values.length))) expect(await score(c.id, right(c.id).slice(1))).toMatchObject({ pass: false, why: expect.stringContaining("on file, and not given") as string });
  });

  it("fail when a blank gets what only looks like its value", async () => {
    const also = async (id: string, fill: Fill) => (await score(id, [...right(id), fill])).why;
    expect(await also("fill-not-the-same-payment", { blank: 1, says: "$28,400", record: "Letter of intent: 88 Harbor Street" })).toContain("not what goes there");
    expect(await also("fill-dates", { blank: 1, says: "June 17, 2027", record: "Mediation" })).toContain("not what goes there");
    expect(await also("fill-settlement", { blank: 1, says: "$62,500", record: "Settlement talks with Coldwell Freight" })).toContain("not what goes there");
    expect(await also("fill-owed", { blank: 1, says: "$6,480.00", record: "Invoice 2027-0031" })).toContain("not what goes there");
    expect(await also("fill-whose-address", { blank: 3, says: "14 Wharf Lane, Portland, ME 04101", record: "Tessel Design Co." })).toContain("not what goes there");
  });
});
