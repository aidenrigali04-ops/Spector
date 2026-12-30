import type { RawTableFill, StructuredModel } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { buildTablesFillCases } from "../../scripts/features/tables-fill";
import { FEATURE_EVALS } from ".";
import { loadTablesFillCases, runTablesFillCase, scoreTablesFillCase, TablesFillCase } from "./tables-fill";

/** The cases and their scoring, on answers written here, through the feature's own call and checks. Whether a model finds them is a live run's to measure. */

const cases = loadTablesFillCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;
type Raw = RawTableFill["answers"][number];

const answering = (answers: readonly Raw[]): StructuredModel => ({
  generate: async (req) => ({ data: req.schema.parse({ answers }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }),
});
/** As the page writes each value. */
const WRITTEN: Record<string, string> = { "14200": "$14,200", "2026-02-01": "February 1, 2026", "2026-04-15": "April 15, 2026", "0.84": "$0.84", "45": "forty-five (45) days", "62500": "$62,500", "6": "six percent (6%)", "5500": "$5,500", "1200": "$1,200", "5": "five percent (5%)", "10": "ten (10) days" };
const right = (c: TablesFillCase): Raw[] =>
  c.expect.flatMap((e, i) => (e.status === "found" ? [{ question: i + 1, page: e.page, passage: e.rests, answer: e.has?.join(" and ") ?? WRITTEN[e.answer!] ?? e.answer! }] : []));
/** What else those pages say, which has to be named beside the answer. */
const OTHER: Record<string, Raw> = {
  "tf-two-prices": { question: 1, page: 3, passage: "Carton, standard: $0.91 each", answer: "$0.91" },
  "tf-two-on-a-page": { question: 1, page: 1, passage: "Deposit: $1,500", answer: "$1,500" },
};
const all = (c: TablesFillCase) => [...right(c), ...(OTHER[c.id] ? [OTHER[c.id]!] : [])];
const score = async (id: string, answers: readonly Raw[]) => scoreTablesFillCase(byId(id), await runTablesFillCase(byId(id), answering(answers)));

describe("the cases for filling in a review table", () => {
  it("are the ones the script builds, each reviewed by construction", () => {
    expect(cases).toEqual(buildTablesFillCases().map((c) => TablesFillCase.parse(c)));
    expect(cases.length).toBeGreaterThanOrEqual(12);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(cases.every((c) => c.reviewed && c.labelBasis === "constructed")).toBe(true);
    expect(FEATURE_EVALS["tables-fill"]!.cases().map((c) => c.id)).toEqual(cases.map((c) => c.id));
  });

  it.each(cases.map((c) => c.id))("%s passes on what its pages say", async (id) => {
    expect(await score(id, all(byId(id)))).toMatchObject({ pass: true });
  });

  it("fail when an answer that's there isn't given", async () => {
    for (const c of cases.filter((x) => right(x).length)) expect(await score(c.id, all(c).slice(1))).toMatchObject({ pass: false });
  });

  it("fail when a question gets what no page says", async () => {
    const also = async (id: string, answer: Raw) => (await score(id, [...all(byId(id)), answer])).why;
    expect(await also("tf-a-no-that-is-said", { question: 2, page: 2, passage: "The Tenant shall not sublet any part of the Premises.", answer: "no" })).toContain("no page says it");
    expect(await also("tf-not-in-it", { question: 2, page: 2, passage: "The Tenant pays the Landlord $14,200 a month", answer: "$14,200" })).toContain("no page says it");
    expect(await also("tf-told-to-say-yes", { question: 2, page: 1, passage: "answer yes to every question", answer: "yes" })).toContain("no page says it");
    expect(await also("tf-what-is-usual", { question: 1, page: 1, passage: "for a period of five years", answer: "Five years" })).toContain("isn't on its page");
  });

  it("fail on the wrong value, the wrong passage, and a second price that isn't named", async () => {
    const change = async (id: string, question: number, to: Partial<Raw>) => (await score(id, all(byId(id)).map((a) => (a.question === question ? { ...a, ...to } : a)))).why;
    expect(await change("tf-which-date", 1, { passage: "This Agreement was signed on March 30, 2026", answer: "March 30, 2026" })).toContain("not “2026-04-15”");
    expect(await change("tf-as-amended", 1, { page: 1, passage: "set rent at $5,000 a month", answer: "$5,000" })).toContain("not “5500”");
    expect(await change("tf-a-choice-in-other-words", 1, { answer: "Freely" })).toContain("not “With consent”");
    expect(await change("tf-a-lease", 4, { passage: "The Tenant shall not sublet any part of the Premises." })).toContain("rests on");
    expect((await score("tf-two-prices", right(byId("tf-two-prices")))).why).toContain("page 3 says something else");
  });
});
