import { isGeneralAnswer, type Answer, type ChatEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { CLIFFORD, fixtureCheckDeps } from "../../test/conversation-sources";
import { BrainError, type StructuredModel } from "../providers/types";
import { converse } from "./converse";
import { context } from "./test-support";
import { caseNameIn, CASE_NOT_FOUND_COPY, treatmentQuestion } from "./treatment-question";

describe("treatmentQuestion", () => {
  it("reads the case name out of a standing question", () => {
    expect(caseNameIn("Is Bowers v. Hardwick still good law?")).toBe("Bowers v. Hardwick");
    expect(caseNameIn("Was Plessy v. Ferguson overruled?")).toBe("Plessy v. Ferguson");
    expect(caseNameIn("Has Brown v. Board of Education been questioned?")).toBe("Brown v. Board of Education");
    expect(caseNameIn("Is it still good law?")).toBeNull();
  });

  it("asks only when the text names or cites a case and asks about its standing", () => {
    expect(treatmentQuestion("Is Bowers v. Hardwick still good law?")).toEqual({ caseName: "Bowers v. Hardwick", hasCitation: false });
    expect(treatmentQuestion("Was 478 U.S. 186 overruled?")).toEqual({ caseName: null, hasCitation: true });
    expect(treatmentQuestion("What did Bowers v. Hardwick hold?")).toBeNull();
    expect(treatmentQuestion("Is a grantor who keeps control of a short-term trust taxed on its income?")).toBeNull();
    expect(treatmentQuestion("Is this still good law?")).toBeNull();
  });
});

const routerRefuses: StructuredModel = {
  async generate() {
    throw new BrainError("the router must not run for a treatment question", "config");
  },
};

async function ask(text: string) {
  const events: ChatEvent[] = [];
  const check = fixtureCheckDeps();
  for await (const e of converse({ text, slash: null, mode: "quick", ctx: context(), messageId: "m-1" }, { model: routerRefuses, check })) events.push(e);
  return events;
}

function answerOf(events: ChatEvent[]): Answer {
  const a = events.find((e) => e.type === "answer");
  if (!a || a.type !== "answer" || isGeneralAnswer(a.answer)) throw new Error("expected a fixed-order answer");
  return a.answer;
}

describe("converse: a treatment question", () => {
  it("goes to the treatment lookup without the router, and states what was read", async () => {
    const events = await ask(`Has ${CLIFFORD} been overruled?`);
    expect(events[0]).toEqual({ type: "routed", intent: "case_law_question" });
    expect(events.at(-1)).toEqual({ type: "final", messageId: "m-1" });
    const answer = answerOf(events);
    expect(answer.bottomLine).toMatch(/^Helvering v\. Clifford, 309 U\.S\. 331: /);
    expect(answer.nextStep).toBeTruthy();
    expect(JSON.stringify(answer)).not.toMatch(/good law/i);
  });

  it("says so when the named case can't be found, and never guesses", async () => {
    const answer = answerOf(await ask("Is Smith v. Jones still good law?"));
    expect(answer.bottomLine).toBe(CASE_NOT_FOUND_COPY("Smith v. Jones"));
    expect(answer.why).toEqual([]);
  });
});
