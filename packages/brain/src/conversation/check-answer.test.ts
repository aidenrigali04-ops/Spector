import { citationStatusWord, type Answer, type ChatEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { CLIFFORD, CLIFFORD_QUOTE, FAKE, fixtureCheckDeps } from "../../test/conversation-sources";
import { answerAsBrief, checkAnswer } from "./check-answer";
import { context } from "./test-support";

type SourceEvent = Extract<ChatEvent, { type: "source" }>;

const LEASE = "The term of this lease ends on 31 March 2027. Rent is $4,000 a month, payable in advance.";

const ANSWER: Answer = {
  bottomLine: "b",
  why: [
    { point: "The Court weighed the powers the grantor kept.", source: { kind: "case", citation: CLIFFORD, quote: CLIFFORD_QUOTE } },
    { point: "A later court applied the rule to a ten-year trust.", source: { kind: "case", citation: FAKE, quote: null } },
    { point: "The lease runs to 2027.", source: { kind: "document", quote: "The term of this lease ends on 31 March 2027." } },
  ],
  missing: [
    { flag: "Rent is due in arrears.", severity: "high", source: { kind: "document", quote: "Rent is $4,000 a month, payable in arrears." } },
    { flag: "Landlord unknown", severity: "medium", source: { kind: "fact", factId: "f1" } },
    { flag: "Nothing", severity: "low", source: { kind: "none" } },
  ],
  nextStep: "n",
  notInRecord: false,
};

async function run(a: Answer = ANSWER) {
  const deps = fixtureCheckDeps();
  const events: SourceEvent[] = [];
  await checkAnswer(a, context({ documents: [{ name: "lease.pdf", text: LEASE }] }), deps, (e) => events.push(e));
  return { events, deps };
}

describe("answerAsBrief", () => {
  it("writes each case source as its point, its quote and its citation, and records where", () => {
    const { text, spans } = answerAsBrief(ANSWER);
    expect(spans.map((s) => [s.item, s.index])).toEqual([
      ["why", 0],
      ["why", 1],
    ]);
    expect(text.slice(spans[0]!.start, spans[0]!.end)).toBe(
      `The Court weighed the powers the grantor kept. "${CLIFFORD_QUOTE}" ${CLIFFORD}.`,
    );
    expect(text.slice(spans[1]!.start, spans[1]!.end)).toBe(`A later court applied the rule to a ten-year trust. ${FAKE}.`);
  });

  it("is empty for an answer with no case", () => {
    expect(answerAsBrief({ ...ANSWER, why: [], missing: [] })).toEqual({ text: "", spans: [] });
  });
});

describe("checkAnswer", () => {
  it("shows a case that doesn't exist as Not found, and keeps it", async () => {
    const { events } = await run();
    const fake = events.find((e) => e.item === "why" && e.index === 1)!;
    expect(fake.citation).not.toBeNull();
    expect(citationStatusWord(fake.citation!)).toBe("Not found");
    expect(fake.quote).toBeNull();
  });

  it("verifies a real case quoted from its opinion", async () => {
    const { events } = await run();
    const real = events.find((e) => e.item === "why" && e.index === 0)!;
    expect(real.citation!.rawText).toContain("309 U.S. 331");
    expect(citationStatusWord(real.citation!)).toBe("Verified");
  });

  it("checks document quotations: exact, and a misquote as a mismatch", async () => {
    const { events, deps } = await run();
    expect(events.find((e) => e.item === "why" && e.index === 2)).toMatchObject({ citation: null, quote: "exact" });
    expect(events.find((e) => e.item === "missing" && e.index === 0)).toMatchObject({ citation: null, quote: "mismatch" });
    expect(deps.verify.quotes).toContain("Rent is $4,000 a month, payable in arrears.");
  });

  it("emits nothing for facts, checks, help and no source, and emits in answer order", async () => {
    const { events } = await run();
    expect(events.map((e) => `${e.item}${e.index}`)).toEqual(["why0", "why1", "why2", "missing0"]);
  });

  it("runs no cite check for an answer with no case", async () => {
    const { events, deps } = await run({ ...ANSWER, why: ANSWER.why.slice(2), missing: [] });
    expect(deps.verify.extracted).toHaveLength(0);
    expect(events).toEqual([{ type: "source", item: "why", index: 0, citation: null, quote: "exact" }]);
  });

  it("says a quotation couldn't be checked (null) when the verify service is down", async () => {
    const deps = fixtureCheckDeps();
    deps.verify.matchQuote = async () => {
      throw new Error("unreachable");
    };
    const events: SourceEvent[] = [];
    await checkAnswer(
      { ...ANSWER, why: ANSWER.why.slice(2), missing: [] },
      context({ documents: [{ name: "lease.pdf", text: LEASE }] }),
      deps,
      (e) => events.push(e),
    );
    expect(events).toEqual([{ type: "source", item: "why", index: 0, citation: null, quote: null }]);
  });
});
