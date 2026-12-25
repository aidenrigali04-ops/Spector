import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { dropEchoedLabel } from "./answer";
import {
  Answer,
  ASK_DOCUMENT_COPY,
  ASK_JURISDICTION_COPY,
  ChatAnswer,
  GENERAL_ANSWER_LABEL,
  GENERAL_STOPPED_COPY,
  generalAnswerLabel,
  isGeneralAnswer,
  normalizeAnswer,
  NOT_IN_RECORD_COPY,
  OUT_OF_SCOPE_COPY,
  SourceRef,
  UNVERIFIED_QUOTE_MARK,
  writtenFromLabel,
} from "./answer";

const none: SourceRef = { kind: "none" };

const answer = (over: Partial<Answer> = {}): Answer => ({
  bottomLine: "  The lease ends in 2027.  ",
  why: [],
  missing: [],
  nextStep: " Calendar the notice date. ",
  notInRecord: false,
  ...over,
});

describe("normalizeAnswer", () => {
  it("keeps three reasons and orders what is missing high, medium, low", () => {
    const why = ["a", "b", "c", "d", "e"].map((point) => ({ point, source: none }));
    const missing = [
      { flag: "low one", severity: "low" as const, source: none },
      { flag: "high one", severity: "high" as const, source: none },
      { flag: "medium one", severity: "medium" as const, source: none },
      { flag: "second high", severity: "high" as const, source: none },
    ];
    const out = normalizeAnswer(answer({ why, missing }));
    expect(out.why.map((w) => w.point)).toEqual(["a", "b", "c"]);
    expect(out.missing.map((m) => m.flag)).toEqual(["high one", "second high", "medium one"]);
  });

  it("trims every text field, the source's included", () => {
    const out = normalizeAnswer(
      answer({
        why: [{ point: "  point ", source: { kind: "document", quote: "  the quote " } }],
        missing: [{ flag: " flag ", severity: "low", source: { kind: "case", citation: " 1 U.S. 1 ", quote: null } }],
      }),
    );
    expect(out.bottomLine).toBe("The lease ends in 2027.");
    expect(out.nextStep).toBe("Calendar the notice date.");
    expect(out.why[0]).toEqual({ point: "point", source: { kind: "document", quote: "the quote" } });
    expect(out.missing[0]!.flag).toBe("flag");
    expect(out.missing[0]!.source).toEqual({ kind: "case", citation: "1 U.S. 1", quote: null });
  });

  it("parses with the schema the model is held to", () => {
    expect(Answer.safeParse(answer({ why: [{ point: "p", source: { kind: "fact", factId: "f1" } }] })).success).toBe(true);
    expect(Answer.safeParse({ ...answer(), why: [{ point: "p", source: { kind: "web" } }] }).success).toBe(false);
  });
});

describe("ChatAnswer", () => {
  it("reads a general answer and a stored fixed-order answer (no kind) alike", () => {
    const general = { kind: "general", text: "Hello.", general: true, citations: [], quotes: [] };
    const g = ChatAnswer.parse(general);
    expect(isGeneralAnswer(g)).toBe(true);
    const a = ChatAnswer.parse(answer());
    expect(isGeneralAnswer(a)).toBe(false);
    expect(a).toMatchObject({ bottomLine: answer().bottomLine });
    expect(ChatAnswer.safeParse({ kind: "general", text: "x" }).success).toBe(false);
    // What a text was written from is kept; an answer stored before it was known has none.
    expect(ChatAnswer.parse({ ...general, writtenFrom: ["Lease amendment"] })).toEqual({ ...general, writtenFrom: ["Lease amendment"] });
    expect(g).not.toHaveProperty("writtenFrom");
  });
});

describe("the label over a general answer", () => {
  it("names the documents a text was written from, two at most, and says they weren't checked", () => {
    expect(writtenFromLabel(["Lease amendment"])).toBe("Written from Lease amendment, not checked against it");
    expect(writtenFromLabel(["Lease amendment", "Demand letter"])).toBe("Written from Lease amendment and Demand letter, not checked against them");
    expect(writtenFromLabel(["Lease amendment", "Demand letter", "Engagement letter"])).toBe("Written from Lease amendment, Demand letter and 1 more, not checked against them");
  });

  it("is the general one for anything no document went into, a text written from none included", () => {
    expect(generalAnswerLabel({ writtenFrom: ["Lease amendment"] })).toBe(writtenFromLabel(["Lease amendment"]));
    for (const none of [{}, { writtenFrom: [] }]) expect(generalAnswerLabel(none)).toBe(GENERAL_ANSWER_LABEL);
  });
});

describe("answer copy", () => {
  it("is the fixed wording", () => {
    expect(NOT_IN_RECORD_COPY).toBe("Not from the record");
    expect(OUT_OF_SCOPE_COPY).toBe("Spector can't help with this request.");
    expect(GENERAL_ANSWER_LABEL).toBe("General answer, not checked against sources");
    expect(UNVERIFIED_QUOTE_MARK).toBe("[quote not checked]");
    expect(GENERAL_STOPPED_COPY).toBe("Stopped before it finished. Not checked.");
    expect(ASK_JURISDICTION_COPY).toBe("Which court or state is this for?");
    expect(ASK_DOCUMENT_COPY).toBe("Which document? Add it with + or paste it.");
  });

  it("never mentions a model provider (browser-safe)", () => {
    const PROVIDER_TERMS = /claude|anthropic|gemini|google|openai|gpt|opus|sonnet|haiku|fable|mythos/i;
    const source = readFileSync(fileURLToPath(new URL("./answer.ts", import.meta.url)), "utf8");
    expect(source).not.toMatch(PROVIDER_TERMS);
  });
});

describe("dropEchoedLabel", () => {
  it("drops a recital of the label that opens a paragraph and keeps the rest", () => {
    expect(dropEchoedLabel("Label: General answer, not checked against sources. This assumes New York law.")).toBe("This assumes New York law.");
    expect(dropEchoedLabel("**General answer, not checked against sources**\n\nThe notice period is thirty days.")).toBe("The notice period is thirty days.");
  });

  it("leaves an answer that only mentions the words mid-sentence, or not at all", () => {
    const plain = "The notice period is thirty days.";
    expect(dropEchoedLabel(plain)).toBe(plain);
    const mid = "This is a general answer, not checked against sources you sent.";
    expect(dropEchoedLabel(mid)).toBe(mid);
    const own = "General answer, not checked against sources, because none were attached, is all this can be.";
    expect(dropEchoedLabel(own)).toBe(own);
  });

  it("drops it whole when it is bold, labelled or quoted", () => {
    expect(dropEchoedLabel("**General answer, not checked against sources.** This assumes New York law.")).toBe("This assumes New York law.");
    expect(dropEchoedLabel("**Label:** General answer, not checked against sources.\n\nThirty days.")).toBe("Thirty days.");
    expect(dropEchoedLabel("> *General answer, not checked against sources*\n\nThirty days.")).toBe("Thirty days.");
  });
});
