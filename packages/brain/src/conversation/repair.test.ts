import type { Answer, ChatEvent, CitationView, GeneralAnswer } from "@spector/core";
import { MemoryCache } from "@spector/sources";
import { describe, expect, it } from "vitest";
import { CLIFFORD, FAKE, fixtureCheckDeps } from "../../test/conversation-sources";
import { userText, type TextRequest } from "../providers/types";
import type { CheckEvent } from "./check-answer";
import type { FoundCases } from "./contracts";
import { converse, type ConversationModel } from "./converse";
import { isBetter, problemsIn, totalOf } from "./repair";
import { context } from "./test-support";

const view = (checks: CitationView["checks"]): CitationView => ({ id: "c", rawText: "1 U.S. 1", authorityKind: "case", checks, badge: "unverified" });
const mention = (text: string, kind: keyof CitationView["checks"], outcome: "fail" | "pass" | "warn"): CheckEvent => ({ type: "mention", field: "text", index: null, text, citation: view({ [kind]: { outcome, reason: "why" } }) });
const found = (...cases: Partial<FoundCases["cases"][number]>[]): FoundCases => ({
  status: "found", read: true, queries: ["q"],
  cases: cases.map((c, i) => ({ name: `Case${i} v. Other`, citation: `${i + 1} N.Y.2d 1`, court: "ny", decided: "1995-01-01", snippet: "", url: "u", ...c })),
});

describe("problemsIn", () => {
  it("finds a case that isn't there, one that doesn't support its point, a wrong quotation; never a pass or a warning", () => {
    const p = problemsIn("text", [{ text: "made up words here", found: false }], [mention("A v. B, 1 U.S. 1", "existence", "fail"), mention("C v. D, 2 U.S. 2", "proposition_support", "fail"), mention("E v. F, 3 U.S. 3", "treatment", "warn"), mention("G v. H", "existence", "pass")], found());
    expect(p.map((x) => x.say).join("\n")).toMatch(/A v\. B[\s\S]*C v\. D[\s\S]*made up words/);
    expect(p).toHaveLength(3);
    expect(totalOf(p)).toBeGreaterThan(totalOf(p.slice(0, 1)));
  });
  it("finds a record that doesn't support its point", () => {
    const e = (outcome: "fail" | "pass"): CheckEvent => ({ type: "source", item: "why", index: 1, citation: null, quote: null, support: { kind: "proposition_support", outcome, performedBy: "auditor_model", reason: "r" } });
    expect(problemsIn("text", [], [e("fail")], found())[0]!.say).toContain("reason 2");
    expect(problemsIn("text", [], [e("pass")], found())).toHaveLength(0);
  });
  it("finds an overruled case relied on without saying so, and lets one said to be overruled stand", () => {
    const f = found({ name: "Plessy v. Ferguson", citation: "163 U.S. 537", overruled: true, standing: "overruled by Brown" });
    expect(problemsIn("The rule is in Plessy v. Ferguson, 163 U.S. 537 (1896).", [], [], f)).toHaveLength(1);
    expect(problemsIn("Plessy v. Ferguson, 163 U.S. 537 (1896), was overruled by Brown.", [], [], f)).toHaveLength(0);
    expect(problemsIn("Nothing is cited.", [], [], f)).toHaveLength(0);
  });
  it("finds contrary authority the search read and the answer leaves out", () => {
    const f = found({ bearing: "states_rule" }, { bearing: "cuts_against", holding: "An exception applies." });
    expect(problemsIn("See Case0 v. Other, 1 N.Y.2d 1.", [], [], f)[0]!.say).toContain("An exception applies.");
    expect(problemsIn("See Case0 v. Other, 1 N.Y.2d 1. But see Case1 v. Other, 2 N.Y.2d 1.", [], [], f)).toHaveLength(0);
  });
});

describe("problemsIn: where a case is cited", () => {
  const f = found({ name: "United States v. Foo", citation: "5 U.S. 137", overruled: true, standing: "overruled by Bar" });
  it("reads what is said beside the citation, not beside the party's name elsewhere", () => {
    expect(problemsIn(`The United States Constitution governs. ${"More words here. ".repeat(40)}United States v. Foo, 5 U. S. 137, was overruled.`, [], [], f)).toHaveLength(0);
  });
  it("does not take one citation for part of another", () => expect(problemsIn("See A v. B, 505 U.S. 1379.", [], [], f)).toHaveLength(0));
});

describe("isBetter", () => {
  const f = found({ bearing: "states_rule" }, { bearing: "applies_rule" });
  const good = "See Case0 v. Other, 1 N.Y.2d 1, and Case1 v. Other, 2 N.Y.2d 1.";
  const draft = { text: `${good} See X v. Y, 9 U.S. 9.`, quotes: [], checks: [mention("X v. Y, 9 U.S. 9", "existence", "fail")] };
  it("takes a rewrite that puts the problem right and keeps the rest", () => expect(isBetter({ text: `${good} No more is cited here.`, quotes: [], checks: [] }, draft, f)).toBe(true));
  it("refuses one whose citations could not be looked up", () => {
    expect(isBetter({ text: `${good} And more words.`, quotes: [], checks: [{ type: "text_unchecked", reason: "down" } as unknown as CheckEvent] }, draft, f)).toBe(false);
    expect(isBetter({ text: `${good} See P v. Q, 8 U.S. 8.`, quotes: [], checks: [mention("P v. Q, 8 U.S. 8", "treatment", "warn")] }, draft, f)).toBe(false);
  });
  it("refuses one that drops a sound case, or most of the answer", () => {
    expect(isBetter({ text: "See Case0 v. Other, 1 N.Y.2d 1, with many other words kept in the answer here.", quotes: [], checks: [] }, draft, f)).toBe(false);
    const long = { ...draft, text: `${draft.text} ${"Each fact is applied here. ".repeat(30)}` };
    expect(isBetter({ text: good, quotes: [], checks: [] }, long, f)).toBe(false);
  });
});

describe("converse: a plain legal question", () => {
  const Q = "Is a grantor taxed on a trust's income he still controls?";
  /** Searches find Clifford; the first answer cites a case that does not exist, the rewrite cites Clifford. */
  function setup(rewrite: string) {
    const texts: TextRequest[] = [];
    const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
    const check = fixtureCheckDeps();
    const model: ConversationModel = {
      async generate(req) {
        const user = userText(req.user);
        const data = req.context?.purpose === "route" ? { intent: "case_law_question", missing: null, recall: null }
          : req.context?.purpose === "suggest_next" ? { suggestions: [] }
          : user.includes("<opinion>") ? { bearing: "states_rule", holding: "", quote: "" }
          : req.context?.purpose === "research_search" ? { queries: ["grantor trust income"], state: "", issue: "Is the grantor taxed?" }
          : null;
        if (data === null) return check.model.generate(req);
        return { data: req.schema.parse(data), usage, servedByFallback: false };
      },
      async generateText(req) {
        texts.push(req);
        const text = !userText(req.user).includes("<draft_answer>") ? `The grantor is taxed. ${FAKE} says so.` : rewrite;
        req.onText?.(text);
        return { text, usage, servedByFallback: false };
      },
    };
    const caseText = { search: async () => [{ clusterId: 1, caseName: "Helvering v. Clifford", dateFiled: "1940-02-26", courtId: "scotus", citations: ["309 U.S. 331"], snippet: "the grantor" }], read: async () => "The grantor is taxed on the income." };
    return { texts, model, check: { ...check, sources: { ...check.sources, cache: new MemoryCache(), caseText } } };
  }
  const run = async (s: ReturnType<typeof setup>) => {
    const events: ChatEvent[] = [];
    for await (const e of converse({ text: Q, slash: null, mode: "quick", ctx: context(), messageId: "m" }, { model: s.model, check: s.check })) events.push(e);
    return { events, answer: events.find((e) => e.type === "answer") as { answer: GeneralAnswer } };
  };

  it("searches first, then puts right an answer that cites a case that doesn't exist", async () => {
    const s = setup(`The grantor is taxed. ${CLIFFORD} says so.`);
    const { events, answer } = await run(s);
    expect(userText(s.texts.at(-2)!.user)).toContain('<found_case name="Helvering v. Clifford"');
    expect(userText(s.texts.at(-1)!.user)).toContain("could not be found at that citation");
    expect(answer.answer.text).toBe(`The grantor is taxed. ${CLIFFORD} says so.`);
    expect(answer.answer.searched).toEqual({ queries: ["grantor trust income"], found: 1 });
    expect(events.filter((e) => e.type === "text_delta").at(-1)).toMatchObject({ reset: true });
    expect(events.filter((e) => e.type === "answer")).toHaveLength(1);
    expect(events.filter((e) => e.type === "mention")).toHaveLength(1);
    expect(events.filter((e) => e.type === "final")).toHaveLength(1);
  });

  it("keeps the first answer, with its failing citation shown, when the rewrite is no better", async () => {
    const s = setup(`The grantor is taxed. ${FAKE} still says so.`);
    const { events, answer } = await run(s);
    expect(answer.answer.text).toContain("says so.");
    expect(answer.answer.text).not.toContain("still");
    expect(events.find((e) => e.type === "mention")).toMatchObject({ citation: { badge: "unverified" } });
  });
});

describe("converse: a legal answer over a document", () => {
  const LEASE = "The grantor keeps the power to manage the trust property.";
  const own = { point: "The deed keeps control with the grantor.", source: { kind: "document" as const, quote: LEASE } };
  const law = (citation: string) => ({ point: "A grantor who keeps control is taxed.", source: { kind: "case" as const, citation, quote: null } });
  const written = (...why: object[]) => ({ bottomLine: "The grantor is taxed.", why, missing: [], nextStep: "Read the deed.", notInRecord: false });
  async function run(rewrite: object, draft: object = written(own, law(FAKE))) {
    const check = fixtureCheckDeps();
    const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
    const turns: string[] = [];
    const model: ConversationModel = {
      async generate(req) {
        const user = userText(req.user);
        const purpose = req.context?.purpose;
        if (purpose === "compose") turns.push(user);
        const data = purpose === "route" ? { intent: "case_law_question", missing: null, recall: null }
          : purpose === "suggest_next" ? { suggestions: [] }
          : purpose === "compose" ? (user.includes("<draft_answer>") ? rewrite : draft)
          : user.includes("<opinion>") ? { bearing: "states_rule", holding: "", quote: "" }
          : purpose === "research_search" ? { queries: ["grantor trust income"], state: "", issue: "Is the grantor taxed?" }
          : null;
        if (data === null) return check.model.generate(req);
        return { data: req.schema.parse(data), usage, servedByFallback: false };
      },
    };
    const caseText = { search: async () => [{ clusterId: 1, caseName: "Helvering v. Clifford", dateFiled: "1940-02-26", courtId: "scotus", citations: ["309 U.S. 331"], snippet: "the grantor" }], read: async () => "The grantor is taxed on the income." };
    const events: ChatEvent[] = [];
    const ctx = context({ documents: [{ name: "Deed.pdf", text: LEASE }] });
    for await (const e of converse({ text: "Under the case law, is the grantor in this deed taxed on the income?", slash: null, mode: "quick", ctx, messageId: "m" }, { model, check: { ...check, sources: { ...check.sources, cache: new MemoryCache(), caseText } } })) events.push(e);
    return { turns, events, answers: events.flatMap((e) => (e.type === "answer" ? [e.answer as Answer] : [])) };
  }

  it("is written again once when its checks find a case that doesn't exist, and is given once", async () => {
    const r = await run(written(own, law(CLIFFORD)));
    expect(r.turns).toHaveLength(2);
    expect(r.turns[1]).toContain("could not be found at that citation");
    expect(r.answers).toHaveLength(1);
    expect(r.answers[0]!.why[1]!.source).toMatchObject({ citation: CLIFFORD });
    expect(r.events.filter((e) => e.type === "source")).toHaveLength(2);
    expect(r.events.filter((e) => e.type === "final")).toHaveLength(1);
  });
  it("keeps the draft when the rewrite loses a point that rests on the member's document", async () => {
    const r = await run(written(law(CLIFFORD)));
    expect(r.turns).toHaveLength(2);
    expect(r.answers[0]!.why).toHaveLength(2);
  });
  it("keeps the draft when the rewrite loses a missing item, or trades one place in the document for another", async () => {
    const flag = { flag: "No successor trustee is named.", severity: "high", source: own.source };
    expect((await run(written(own, law(CLIFFORD)), { ...written(own, law(FAKE)), missing: [flag] })).answers[0]!.missing).toHaveLength(1);
    const other = { ...own, source: { kind: "document" as const, quote: "power to manage the trust property" } };
    const elsewhere = { ...own, source: { kind: "document" as const, quote: "The grantor keeps the" } };
    expect((await run(written(elsewhere, law(CLIFFORD)), written(other, law(FAKE)))).answers[0]!.why[0]!.source).toMatchObject({ quote: "power to manage the trust property" });
  });
});
