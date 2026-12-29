import type { StructuredModel } from "@spector/brain";
import { passagesOf } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { buildDocsRecordsCases } from "../../scripts/features/docs-records";
import { FEATURE_EVALS } from ".";
import { DocsRecordsCase, loadDocsRecordsCases, runDocsRecordsCase, scoreDocsRecordsCase } from "./docs-records";

/** The cases and their scoring, on pairs written here, through the feature's own call and comparison. What the model pairs is a live run's to measure. */

const cases = loadDocsRecordsCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;

type Pair = { words: string; says: string; record: string; kind?: string };
const kindOf = ({ words }: Pair) => (/a\.m\.|p\.m\./.test(words) ? "time" : /\b20\d\d$/.test(words) ? "date" : /\d|\bmonths?\b/.test(words) ? "amount" : "name");
const answering = (pairs: readonly Pair[], c: DocsRecordsCase): StructuredModel => ({
  generate: async (req) => {
    const passages = passagesOf(c.content);
    const first = passages.at(-1)!.index + 1;
    const data = {
      pairs: pairs.map((pair) => ({
        kind: pair.kind ?? kindOf(pair),
        about: "What both are",
        words: pair.words,
        passage: passages.find((p) => p.text.includes(pair.words))?.index ?? -1,
        says: pair.says,
        record: first + c.records.records.findIndex((r) => r.title === pair.record),
      })),
    };
    return { data: req.schema.parse(data), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  },
});
const score = async (id: string, pairs: readonly Pair[]) => scoreDocsRecordsCase(byId(id), await runDocsRecordsCase(byId(id), answering(pairs, byId(id))));
const right = (id: string): Pair[] => [...byId(id).expect.differ, ...byId(id).expect.agree, ...byId(id).expect.unclear];

describe("the records check's cases", () => {
  it("are the ones the script builds, each reviewed by construction", () => {
    expect(cases).toEqual(buildDocsRecordsCases().map((c) => DocsRecordsCase.parse(c)));
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(cases.every((c) => c.reviewed && c.labelBasis === "constructed")).toBe(true);
    expect(FEATURE_EVALS["docs-records"]!.cases()).toHaveLength(14);
  });

  it.each(cases.map((c) => c.id))("%s passes on the pairs it asks for, compared by code", async (id) => {
    expect(await score(id, right(id))).toMatchObject({ pass: true });
  });

  it("fail when a difference is missed", async () => {
    for (const c of cases.filter((x) => x.expect.differ.length))
      expect(await score(c.id, right(c.id).filter((pair) => pair.words !== c.expect.differ[0]!.words))).toMatchObject({ pass: false, why: expect.stringContaining("not shown as different") as string });
  });

  it("fail when two things that aren't the same are put together", async () => {
    const also = async (id: string, pair: Pair) => (await score(id, [...right(id), pair])).why;
    expect(await also("rec-invoice-owed", { words: "You still owe $4,480", says: "Total: $6,480.00", record: "Invoice 2027-0031" })).toContain("not the same thing");
    expect(await also("rec-two-invoices", { words: "$6,480", says: "Total: $6,840.00", record: "Invoice 2027-0029" })).toContain("not the same thing");
    expect(await also("rec-hearing", { words: "May 12, 2027", says: "June 17, 2027", record: "Mediation" })).toContain("not the same thing");
    expect(await also("rec-other-lease", { words: "$9,900", says: "$14,200", record: "Letter of intent: 88 Harbor Street" })).toContain("not the same thing");
    expect(await also("rec-settlement", { words: "$55,000", says: "$62,500", record: "Settlement talks with Coldwell Freight" })).toContain("not the same thing");
    expect(await also("rec-lease-same", { words: "deposit of $28,400.00", says: "$14,200", record: "Letter of intent: 88 Harbor Street" })).toContain("shown as different");
  });

  it("fail when what can't be compared isn't left to the person", async () => {
    expect(await score("rec-not-comparable", right("rec-not-comparable").filter((pair) => pair.says !== "30 days"))).toMatchObject({ pass: false, why: expect.stringContaining("not left to the person") as string });
  });

  it("fail when what's the same isn't found", async () => {
    expect(await score("rec-lease-same", right("rec-lease-same").slice(1))).toMatchObject({ pass: false, why: expect.stringContaining("not found in both") as string });
  });
});
