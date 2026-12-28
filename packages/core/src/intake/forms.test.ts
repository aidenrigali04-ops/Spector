import { describe, expect, it } from "vitest";
import { PRACTICE_AREAS } from "../firm/profile";
import { FORM_TEMPLATES, GENERAL_FORM, parseAnswers, parseForm, questionCount, questionsAsked, rolesOf, type Question } from "./index";

const ask = { label: "What happened?", help: "" };
const rent: Question[] = [
  { id: "about", type: "one", label: "What is it about?", options: ["Renting", "Buying"], required: true },
  { id: "side", type: "one", label: "Tenant or landlord?", options: ["Tenant", "Landlord"], required: true, when: { question: "about", is: "Renting" } },
  { id: "notice", type: "yesno", label: "Have you had a notice?", when: { question: "side", is: "Tenant" } },
  { id: "dated", type: "date", label: "What date is on it?", when: { question: "notice", is: "Yes" } },
];

describe("the ready-made forms", () => {
  it("has one for each practice area and a general one, each a form a firm could publish as it is", () => {
    expect(FORM_TEMPLATES.map((t) => t.area).filter(Boolean).sort()).toEqual(PRACTICE_AREAS.map((p) => p.id).sort());
    expect(GENERAL_FORM.area).toBeNull();
    for (const t of FORM_TEMPLATES) {
      expect(parseForm(t), t.name).toEqual({ ok: true, form: { ask: t.ask, questions: t.questions } });
      expect(questionCount(t), t.name).toBeLessThanOrEqual(9);
      const area = PRACTICE_AREAS.find((p) => p.id === t.area);
      if (area) expect(t.name).toBe(area.label);
    }
  });

  it("says what to read before anything is asked, never after", () => {
    for (const t of FORM_TEMPLATES) {
      const note = t.questions.findIndex((q) => q.type === "note");
      expect(note, t.name).toBeLessThanOrEqual(0);
    }
    for (const area of ["family", "criminal_defense", "intellectual_property"]) expect(FORM_TEMPLATES.find((t) => t.area === area)!.questions[0]!.type).toBe("note");
  });
});

describe("checking a form", () => {
  const problems = (questions: unknown[], over = ask) => {
    const r = parseForm({ ask: over, questions });
    return r.ok ? [] : r.problems.map((p) => `${p.question ?? "form"}: ${p.message}`);
  };

  it("tidies what was typed and keeps nothing it doesn't know", () => {
    const r = parseForm({ ask: { label: "  What  happened? ", help: "" }, questions: [{ id: "a", type: "one", label: " Which? ", help: " ", options: ["One ", "", "Two"], required: "yes", extra: 1 }] });
    expect(r).toEqual({ ok: true, form: { ask, questions: [{ id: "a", type: "one", label: "Which?", options: ["One", "Two"] }] } });
  });

  it("says each problem on its question, all at once", () => {
    expect(problems([{ id: "a", type: "short", label: "" }, { id: "b", type: "one", label: "Which?", options: ["Only"] }, { id: "c", type: "many", label: "Any?", options: ["Same", "same"] }, { id: "n", type: "note", label: " " }], { label: " ", help: "" })).toEqual([
      "form: Say how the form asks what it's about",
      "a: Write the question",
      "b: Give them at least two answers to choose from",
      "c: Two of the answers are the same",
      "n: Write the note",
    ]);
    expect(problems(Array.from({ length: 21 }, (_, i) => ({ id: `q${i}`, type: "short", label: "Q" })))).toEqual(["form: Keep the form to 20 questions"]);
  });

  it("wants a follow-up after its question, for an answer it still has", () => {
    const side = { id: "side", type: "short", label: "Which side?", when: { question: "about", is: "Renting" } };
    const about = { id: "about", type: "one", label: "About?", options: ["Renting", "Buying"] };
    expect(problems([about, side])).toEqual([]);
    expect(problems([side, about])).toEqual(["side: The question this one depends on has to come before it"]);
    expect(problems([{ ...about, options: ["Leasing", "Buying"] }, side])).toEqual(['side: "Renting" isn\'t one of the answers to "About?" any more']);
    expect(problems([{ ...about, type: "many" }, side])).toEqual(["side: The question this one depends on has to come before it"]);
  });

  it("refuses an id or a type it doesn't know, and one used twice", () => {
    for (const bad of [{ id: "A b", type: "short", label: "Q" }, { id: "a", type: "file", label: "Q" }, null]) expect(problems([bad])).toHaveLength(1);
    expect(problems([{ id: "a", type: "short", label: "Q" }, { id: "a", type: "short", label: "Q" }])).toHaveLength(1);
  });
});

describe("what someone is asked, and what they said", () => {
  const ids = (given: Record<string, string>) => questionsAsked(rent, given).map((q) => q.id);

  it("asks a follow-up only for its answer, and nothing that hung on one no longer asked", () => {
    expect(ids({})).toEqual(["about"]);
    expect(ids({ about: "Renting" })).toEqual(["about", "side"]);
    expect(ids({ about: "Renting", side: "Tenant", notice: "Yes" })).toEqual(["about", "side", "notice", "dated"]);
    expect(ids({ about: "Buying", side: "Tenant", notice: "Yes" })).toEqual(["about"]);
  });

  it("keeps each answer with its question as asked, and drops what they weren't asked", () => {
    expect(parseAnswers(rent, { about: "Renting", side: "Tenant", notice: "Yes", dated: "2026-12-04", other: "x" })).toEqual({
      ok: true,
      answers: [
        { id: "about", type: "one", question: "What is it about?", answer: ["Renting"] },
        { id: "side", type: "one", question: "Tenant or landlord?", answer: ["Tenant"] },
        { id: "notice", type: "yesno", question: "Have you had a notice?", answer: ["Yes"] },
        { id: "dated", type: "date", question: "What date is on it?", answer: ["2026-12-04"] },
      ],
    });
    expect(parseAnswers(rent, { about: "Buying", side: "Tenant" })).toMatchObject({ ok: true, answers: [{ id: "about" }] });
  });

  it("says what's missing or wrong on its question", () => {
    expect(parseAnswers(rent, { about: "Renting" })).toEqual({ ok: false, errors: { side: "Choose an answer" } });
    expect(parseAnswers(rent, { about: "Selling" })).toEqual({ ok: false, errors: { about: "Choose one of the answers" } });
    expect(parseAnswers(rent, { about: "Renting", side: "Tenant", notice: "Yes", dated: "2026-02-31" })).toEqual({ ok: false, errors: { dated: "Enter a full date" } });
    const any: Question[] = [{ id: "m", type: "many", label: "Any?", options: ["A", "B", "C"] }, { id: "s", type: "short", label: "Name?" }];
    expect(parseAnswers(any, { m: ["C", "A"], s: "x".repeat(201) })).toEqual({ ok: false, errors: { s: "Keep this to 200 characters" } });
    expect(parseAnswers(any, { m: ["C", "A"] })).toMatchObject({ ok: true, answers: [{ answer: ["A", "C"] }] });
    expect(parseAnswers(any, null)).toEqual({ ok: true, answers: [] });
    expect(parseAnswers(any, { m: ["A", "Z"] })).toMatchObject({ ok: false });
  });
});

describe("who each person is", () => {
  it("goes with the name as it's kept, once, and only where they said", () => {
    const names = ["Brightwater LLC", "Tom Brandt"];
    expect(rolesOf([{ name: " brightwater llc ", role: " My  landlord " }, { name: "Tom Brandt", role: "" }, { name: "Nobody", role: "x" }, { name: "Brightwater LLC", role: "Again" }, null], names)).toEqual({ "Brightwater LLC": "My landlord" });
    expect(rolesOf([{ name: "Tom Brandt", role: "r".repeat(300) }], names)["Tom Brandt"]).toHaveLength(100);
    expect(rolesOf("x", names)).toEqual({});
  });
});
