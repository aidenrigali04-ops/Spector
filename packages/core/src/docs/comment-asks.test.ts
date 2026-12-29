import { describe, expect, it } from "vitest";
import { asksAboutComments, changeAskedIn } from "./comment-asks";

describe("a question about a document's comments", () => {
  it.each(["What's still open in the comments?", "Summarize the feedback", "Which threads are unresolved?", "Has anyone replied?"])("%s", (q) => expect(asksAboutComments([q])).toBe(true));

  it("is one that names somebody who wrote one, as a name is written", () => {
    expect(asksAboutComments(["What did Priya want changed?"], ["Priya Natarajan"])).toBe(true);
    expect(asksAboutComments(["What will the rent be, and who may mark it up?"], ["Will Hart", "Mark Boyd"])).toBe(false);
    expect(asksAboutComments(["What is the rent?"], ["Priya Natarajan"])).toBe(false);
  });

  it("goes on being one after a question that was", () => {
    expect(asksAboutComments(["Catch me up on the comments", "And the second?"])).toBe(true);
  });
});

describe("the change a thread asks for", () => {
  const first = { who: "Priya Natarajan", body: "Thirty days is too short.\nCan we say sixty?" };

  it("says what was written, oldest first, and names nobody who wrote it", () => {
    expect(changeAskedIn([first])).toBe("Make the change this comment asks for.\nThe comment: Thirty days is too short. Can we say sixty?");
    expect(changeAskedIn([first, { who: "Sam Reyes", body: "Make it forty-five." }])).toBe(
      "Make the change this comment asks for, as it was settled in the replies.\nThe comment: Thirty days is too short. Can we say sixty?\nThe reply: Make it forty-five.",
    );
    expect(changeAskedIn([first, { who: "Dana Okafor", body: "Why?" }, { who: "Sam Reyes", body: "Make it forty-five." }]).split("\n").slice(2)).toEqual(["A reply: Why?", "The newest reply: Make it forty-five."]);
    expect(changeAskedIn([])).toBe("");
  });

  it("keeps the first and the newest when there's too much, and says some are left out", () => {
    const replies = Array.from({ length: 30 }, (_, i) => ({ who: "Sam Reyes", body: `Reply ${i}. ${"More on it. ".repeat(12)}` }));
    const asked = changeAskedIn([first, ...replies]);
    expect(asked.length).toBeLessThanOrEqual(2_000);
    expect(asked).toContain("Thirty days");
    expect(asked).toContain("The newest reply: Reply 29.");
    expect(asked).toContain("(Some replies in between aren't given here.)\nA reply: Reply 1");
    expect(asked).not.toContain("Reply 3.");
  });

  it("never leaves out what was settled because the comments are long", () => {
    const long = (says: string, n: number) => ({ who: "Sam Reyes", body: `${says} ${"and so on ".repeat(n)}` });
    for (const [a, b] of [[100, 60], [490, 2], [2, 490], [490, 490]] as const) {
      const asked = changeAskedIn([long("Say thirty days", a), long("No, forty-five", b)]);
      expect(asked.length, `${a}, ${b}`).toBeLessThanOrEqual(2_000);
      expect(asked).toContain("The comment: Say thirty days");
      expect(asked).toContain("The reply: No, forty-five");
      expect(asked.includes("…"), `${a}, ${b}`).toBe(a + b > 200);
    }
    expect(changeAskedIn([long("Say thirty days", 490)])).toMatch(/…$/);
    expect(changeAskedIn([long("Say thirty days", 490)]).length).toBeLessThanOrEqual(2_000);
  });
});
