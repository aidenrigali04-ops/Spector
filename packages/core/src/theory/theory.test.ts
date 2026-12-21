import { describe, expect, it } from "vitest";
import { diffTheory, theorySame } from "./theory";

describe("comparing case theory versions", () => {
  const v1 = {
    issues: [
      { title: "Breach of contract", priority: "high" as const },
      { title: "Lost profits", priority: "low" as const },
    ],
    assumptions: ["Notice reached them on 3 March"],
    evidence: [{ label: "Notice letter", note: "Signed for" }],
  };

  it("names what was added, dropped and reprioritized", () => {
    const v2 = {
      issues: [
        { title: "lost profits", priority: "high" as const },
        { title: "Breach of warranty", priority: "high" as const },
      ],
      assumptions: ["Notice reached them on 3 March", "The warranty survived delivery"],
      evidence: [{ label: "Delivery logs" }],
    };
    expect(diffTheory(v1, v2)).toEqual({
      issuesAdded: [{ title: "Breach of warranty", priority: "high" }],
      issuesRemoved: [{ title: "Breach of contract", priority: "high" }],
      priorityChanged: [{ title: "lost profits", from: "low", to: "high" }],
      assumptionsAdded: ["The warranty survived delivery"],
      assumptionsRemoved: [],
      evidenceAdded: [{ label: "Delivery logs" }],
      evidenceRemoved: [{ label: "Notice letter", note: "Signed for" }],
    });
  });

  it("sees a restored version as the same", () => {
    expect(theorySame(diffTheory(v1, structuredClone(v1)))).toBe(true);
  });
});
