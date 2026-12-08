import { isGeneralAnswer, type Answer, type ChatEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { CLIFFORD, fixtureCheckDeps } from "../../test/conversation-sources";
import { BrainError, type StructuredModel } from "../providers/types";
import { converse } from "./converse";
import { context } from "./test-support";
import { FixtureChatModel } from "./fixture";
import {
  answerTreatmentQuestion,
  caseNameIn,
  CASE_NOT_FOUND_COPY,
  SEARCH_DOWN_COPY,
  treatmentQuestion,
  whichCaseCopy,
} from "./treatment-question";

describe("treatmentQuestion", () => {
  it("reads the case name out of a standing question", () => {
    expect(caseNameIn("Is Bowers v. Hardwick still good law?")).toBe("Bowers v. Hardwick");
    expect(caseNameIn("Was Plessy v. Ferguson overruled?")).toBe("Plessy v. Ferguson");
    expect(caseNameIn("Has Brown v. Board of Education been questioned?")).toBe(
      "Brown v. Board of Education",
    );
    expect(caseNameIn("Is it still good law?")).toBeNull();
  });

  it("takes only a short question about a named or cited case's status", () => {
    expect(treatmentQuestion("Is Bowers v. Hardwick still good law?")).toEqual({
      caseName: "Bowers v. Hardwick",
      hasCitation: false,
    });
    expect(treatmentQuestion("Was 478 U.S. 186 overruled?")).toEqual({
      caseName: null,
      hasCitation: true,
    });
    expect(treatmentQuestion("Was Bowers v. Hardwick (1986) overruled?")).toMatchObject({
      caseName: "Bowers v. Hardwick",
      year: "1986",
    });
    expect(treatmentQuestion("What did Bowers v. Hardwick hold?")).toBeNull();
    expect(
      treatmentQuestion(
        "Is a grantor who keeps control of a short-term trust taxed on its income?",
      ),
    ).toBeNull();
    expect(treatmentQuestion("Is this still good law?")).toBeNull();
  });

  it("leaves requests for work to the router, even with a case and a signal word", () => {
    expect(
      treatmentQuestion("Draft a motion explaining why Bowers v. Hardwick was overruled"),
    ).toBeNull();
    expect(
      treatmentQuestion("Summarize the facts of Acme v. Beta, which the trial court reversed"),
    ).toBeNull();
    expect(treatmentQuestion("Can you explain why Bowers v. Hardwick was overruled?")).toBeNull();
    expect(treatmentQuestion("Acme v. Beta was reversed on appeal.")).toBeNull();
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
  for await (const e of converse(
    { text, slash: null, mode: "quick", ctx: context(), messageId: "m-1" },
    { model: routerRefuses, check },
  ))
    events.push(e);
  return events;
}

function answerOf(events: ChatEvent[]): Answer {
  const a = events.find((e) => e.type === "answer");
  if (!a || a.type !== "answer" || isGeneralAnswer(a.answer))
    throw new Error("expected a fixed-order answer");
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

  it("says CourtListener couldn't be searched when it can't, never that the case doesn't exist", async () => {
    const answer = answerOf(await ask("Is Smith v. Jones still good law?"));
    expect(answer.bottomLine).toBe(SEARCH_DOWN_COPY("Smith v. Jones"));
    expect(answer.why).toEqual([]);
  });

  it("never sends a request for work to CourtListener or the treatment lookup", async () => {
    const check = fixtureCheckDeps();
    const urls: string[] = [];
    const recorded = check.sources.fetch;
    check.sources.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      urls.push(String(input));
      return recorded(input, init);
    }) as typeof fetch;
    const events: ChatEvent[] = [];
    const text = "Draft a motion explaining why Acme Holdings v. Beta Corp was reversed";
    for await (const e of converse(
      { text, slash: null, mode: "quick", ctx: context(), messageId: "m-1" },
      { model: new FixtureChatModel(), check },
    ))
      events.push(e);
    expect(urls.some((u) => decodeURIComponent(u).includes("Acme Holdings"))).toBe(false);
  });
});

/** CourtListener's name search answering with these cases; everything else is not found. */
function nameSearch(clusters: { id: number; name: string; date: string; cite: string }[]) {
  const check = fixtureCheckDeps();
  const searched: string[] = [];
  check.sources.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes("/search/") && decodeURIComponent(url).includes("caseName:")) {
      searched.push(decodeURIComponent(url.replace(/\+/g, " ")));
      const results = clusters.map((c) => ({
        cluster_id: c.id,
        caseName: c.name,
        dateFiled: c.date,
        court_id: "ca9",
        citation: [c.cite],
        absolute_url: `/opinion/${c.id}/x/`,
      }));
      return new Response(JSON.stringify({ count: results.length, results }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { check, searched };
}

describe("answerTreatmentQuestion: which case", () => {
  const ACME = {
    id: 11,
    name: "Acme Holdings v. Beta Corp",
    date: "2001-05-01",
    cite: "250 F.3d 100",
  };
  const ACME_II = {
    id: 12,
    name: "Acme Holdings v. Beta Corp",
    date: "2004-02-01",
    cite: "360 F.3d 9",
  };
  const ACME_GAMMA = {
    id: 13,
    name: "Acme Holdings v. Gamma",
    date: "2005-02-01",
    cite: "400 F.3d 1",
  };

  it("takes a full name that matches one case, never a case that shares only one party", async () => {
    const { check } = nameSearch([ACME_GAMMA, ACME]);
    const q = treatmentQuestion("Is Acme Holdings v. Beta Corp still good law?")!;
    const reply = await answerTreatmentQuestion(
      q,
      "Is Acme Holdings v. Beta Corp still good law?",
      check,
    );
    expect(reply.kind).toBe("answer");
    if (reply.kind === "answer")
      expect(reply.answer.bottomLine).toMatch(/^Acme Holdings v\. Beta Corp, 250 F\.3d 100: /);
  });

  it("asks which case when more than one has that name", async () => {
    const { check } = nameSearch([ACME, ACME_II]);
    const text = "Is Acme Holdings v. Beta Corp still good law?";
    const reply = await answerTreatmentQuestion(treatmentQuestion(text)!, text, check);
    expect(reply).toEqual({
      kind: "clarify",
      question: whichCaseCopy("Acme Holdings v. Beta Corp", [
        "Acme Holdings v. Beta Corp, 250 F.3d 100 (2001)",
        "Acme Holdings v. Beta Corp, 360 F.3d 9 (2004)",
      ]),
    });
  });

  it("uses the year asked to tell them apart, and says not found when nothing has the full name", async () => {
    const { check, searched } = nameSearch([ACME, ACME_II]);
    const text = "Was Acme Holdings v. Beta Corp (2004) reversed?";
    const reply = await answerTreatmentQuestion(treatmentQuestion(text)!, text, check);
    expect(reply.kind === "answer" && reply.answer.bottomLine).toMatch(
      /^Acme Holdings v\. Beta Corp, 360 F\.3d 9: /,
    );
    expect(searched[0]).toContain("dateFiled:[2004-01-01 TO 2004-12-31]");
    const none = nameSearch([ACME_GAMMA]);
    const other = "Is Acme Holdings v. Beta Corp still good law?";
    const missing = await answerTreatmentQuestion(treatmentQuestion(other)!, other, none.check);
    expect(missing.kind === "answer" && missing.answer.bottomLine).toBe(
      CASE_NOT_FOUND_COPY("Acme Holdings v. Beta Corp"),
    );
  });

  it("in chat, asks which case as a clarifying question", async () => {
    const { check } = nameSearch([ACME, ACME_II]);
    const events: ChatEvent[] = [];
    const text = "Is Acme Holdings v. Beta Corp still good law?";
    for await (const e of converse(
      { text, slash: null, mode: "quick", ctx: context(), messageId: "m-1" },
      { model: routerRefuses, check },
    ))
      events.push(e);
    expect(events.map((e) => e.type)).toEqual(["routed", "clarify", "final"]);
  });
});
