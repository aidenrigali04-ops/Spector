import { describe, expect, it } from "vitest";
import { copyAfter, draftOf, dropOption, leadsFor, moveTo, newQuestion, parseForm, place, rewordOption, settle, without, type Question } from "./index";

const ABOUT: Question = { id: "about", type: "one", label: "What is it about?", options: ["Renting", "A neighbor"], required: true };
const SIDE: Question = { id: "side", type: "short", label: "Which side?", when: { question: "about", is: "Renting" } };
const PAPERS: Question = { id: "papers", type: "yesno", label: "Any papers?" };
const DATED: Question = { id: "dated", type: "date", label: "What date?", when: { question: "papers", is: "Yes" } };
const ALL = [ABOUT, SIDE, PAPERS, DATED];
const ids = (qs: Question[]) => qs.map((q) => q.id).join(" ");

describe("changing a form", () => {
  it("moves a question to where the line is, with the list as it stood", () => {
    expect(ids(moveTo(ALL, "papers", 0).questions)).toBe("papers about side dated");
    expect(ids(moveTo(ALL, "about", 1).questions)).toBe("about side papers dated");
    expect(ids(moveTo(ALL, "side", 4).questions)).toBe("about papers dated side");
    expect(moveTo(ALL, "side", 4).freed).toEqual([]);
    expect(ids(moveTo(ALL, "gone", 0).questions)).toBe("about side papers dated");
  });

  it("asks a follow-up of everybody once its question comes after it, or is gone", () => {
    const moved = moveTo(ALL, "about", 4);
    expect(moved.freed.map((q) => q.id)).toEqual(["side"]);
    expect(moved.questions.find((q) => q.id === "side")).not.toHaveProperty("when");
    const cut = without(ALL, "papers");
    expect(ids(cut.questions)).toBe("about side dated");
    expect(cut.freed.map((q) => q.id)).toEqual(["dated"]);
    expect(settle(ALL)).toEqual({ questions: ALL, freed: [] });
  });

  it("keeps a follow-up on its answer as that's reworded, letter by letter, and lets go when it's taken away", () => {
    let qs: Question[] = ALL;
    for (const text of ["Rentin", "", "L", "Leases"]) qs = rewordOption(qs, "about", 0, text);
    expect(qs[0]!.options).toEqual(["Leases", "A neighbor"]);
    expect(qs[1]!.when).toEqual({ question: "about", is: "Leases" });
    const cut = dropOption(qs, "about", 0);
    expect(cut.freed.map((q) => q.id)).toEqual(["side"]);
    expect(dropOption(qs, "about", 1).freed).toEqual([]);
    // Reworded to read as another does, for a moment: the other's own wording doesn't take the follow-up.
    const twins = rewordOption(rewordOption(qs, "about", 1, "Leases"), "about", 1, "A neighbor");
    expect(twins[1]!.when).toEqual({ question: "about", is: "Leases" });
  });

  it("copies a question under itself, with an answer list of its own", () => {
    const qs = copyAfter(ALL, "about", "copy");
    expect(ids(qs)).toBe("about copy side papers dated");
    expect(qs[1]!.options).toEqual(ABOUT.options);
    expect(qs[1]!.options).not.toBe(ABOUT.options);
    expect(qs[2]!.when).toEqual({ question: "about", is: "Renting" });
  });

  it("offers only earlier questions with one answer, once they're worded", () => {
    expect(leadsFor(ALL, "dated").map((q) => q.id)).toEqual(["about", "papers"]);
    expect(leadsFor(ALL, "about")).toEqual([]);
    expect(leadsFor([newQuestion("one", "new"), ...ALL], "side").map((q) => q.id)).toEqual(["about"]);
  });
});

describe("a form half written", () => {
  it("is kept as it stands, and can't be published until it's finished", () => {
    const form = { ask: { label: "", help: "" }, questions: place(ALL, newQuestion("many", "new"), 1) };
    expect(draftOf(form)).toEqual(form);
    expect(draftOf(JSON.parse(JSON.stringify(form)))).toEqual(form);
    const checked = parseForm(draftOf(form));
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.problems.map((p) => p.question)).toEqual([null, "new", "new"]);
  });

  it("isn't kept when it isn't a form", () => {
    for (const raw of [null, "x", {}, { ask: {}, questions: "no" }, { ask: {}, questions: [{ id: "A b", type: "one" }] }, { ask: {}, questions: [{ id: "a", type: "file" }] }, { ask: {}, questions: [PAPERS, PAPERS] }, { ask: {}, questions: Array.from({ length: 21 }, (_, i) => ({ ...PAPERS, id: `q${i}` })) }])
      expect(draftOf(raw)).toBeNull();
    expect(draftOf({ ask: { label: 3 }, questions: [{ ...PAPERS, extra: "x", options: ["a"], required: "yes" }] })).toEqual({ ask: { label: "", help: "" }, questions: [PAPERS] });
  });
});
