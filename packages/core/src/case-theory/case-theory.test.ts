import { describe, expect, it } from "vitest";
import { assumptionMoved, assumptionProblem, compareTheories, lineChanges, TheoryContentSchema, tidyTheory, type TheoryContent } from "./index";

const v1: TheoryContent = {
  summary: "The landlord breached the repair covenant.",
  issues: [
    { key: "a", title: "Breach of covenant", priority: "high", assumptions: ["Notice was given"], evidence: ["Letter of 3 March"] },
    { key: "b", title: "Constructive eviction", priority: "low", assumptions: [], evidence: [] },
  ],
};

describe("compareTheories", () => {
  it("finds nothing between a theory and itself", () => {
    const c = compareTheories(v1, v1);
    expect(c.changed).toBe(false);
    expect(c.issues.map((i) => i.status)).toEqual(["same", "same"]);
  });

  it("names what changed in each issue, and what was added and removed", () => {
    const v2: TheoryContent = {
      summary: v1.summary,
      issues: [
        { ...v1.issues[0]!, priority: "medium", evidence: ["Letter of 3 March", "Photos"] },
        { key: "c", title: "Rent abatement", priority: "high", assumptions: [], evidence: [] },
      ],
    };
    const c = compareTheories(v1, v2);
    expect(c.changed).toBe(true);
    expect(c.summaryChanged).toBe(false);
    expect(c.issues).toMatchObject([
      { key: "a", status: "changed", fields: ["priority", "evidence"] },
      { key: "c", status: "added" },
      { key: "b", status: "removed" },
    ]);
  });

  it("notices a reordering", () => {
    const c = compareTheories(v1, { ...v1, issues: [v1.issues[1]!, v1.issues[0]!] });
    expect(c.issues.find((i) => i.key === "a")).toMatchObject({ status: "changed", fields: ["order"] });
  });
});

describe("tidyTheory and the schema", () => {
  it("drops blank lines and untitled issues", () => {
    const tidy = tidyTheory({
      summary: "  x ",
      issues: [
        { key: "a", title: " A ", priority: "high", assumptions: ["", " one "], evidence: [" "] },
        { key: "b", title: "  ", priority: "low", assumptions: [], evidence: [] },
      ],
    });
    expect(tidy).toEqual({ summary: "x", issues: [{ key: "a", title: "A", priority: "high", assumptions: ["one"], evidence: [] }] });
    expect(TheoryContentSchema.safeParse(tidy).success).toBe(true);
  });

  it("refuses two issues with one key", () => {
    expect(TheoryContentSchema.safeParse({ summary: "", issues: [v1.issues[0], v1.issues[0]] }).success).toBe(false);
  });
});

describe("assumptions", () => {
  it("an unknown limit, later known, has moved", () => {
    expect(assumptionMoved({ state: "unknown", value: null }, { state: "known", value: "$1,000,000" })).toBe(true);
    expect(assumptionMoved({ state: "unknown", value: null }, { state: "unknown", value: "" })).toBe(false);
  });

  it("a known assumption needs its value", () => {
    expect(assumptionProblem({ state: "known", value: " " })).toBe("Say what is known.");
    expect(assumptionProblem({ state: "unknown", value: null })).toBeNull();
  });

  it("lineChanges lists added and removed lines", () => {
    expect(lineChanges(["a", "b"], ["b", "c"])).toEqual({ added: ["c"], removed: ["a"] });
  });
});
