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

  it("says who wrote what, oldest first", () => {
    expect(changeAskedIn([first])).toBe("Make the change this comment asks for.\nPriya Natarajan wrote: Thirty days is too short. Can we say sixty?");
    expect(changeAskedIn([first, { who: "Sam Reyes", body: "Make it forty-five." }])).toBe(
      "Make the change this comment asks for, as it was settled in the replies.\nPriya Natarajan wrote: Thirty days is too short. Can we say sixty?\nSam Reyes replied: Make it forty-five.",
    );
    expect(changeAskedIn([])).toBe("");
  });

  it("keeps the first and the newest when there's too much", () => {
    const replies = Array.from({ length: 30 }, (_, i) => ({ who: "Sam Reyes", body: `Reply ${i}. ${"More on it. ".repeat(12)}` }));
    const asked = changeAskedIn([first, ...replies]);
    expect(asked.length).toBeLessThanOrEqual(2_000);
    expect(asked).toContain("Thirty days");
    expect(asked).toContain("Reply 29.");
    expect(asked).not.toContain("Reply 3.");
    expect(changeAskedIn([{ who: "Sam Reyes", body: "x".repeat(5_000) }]).length).toBeLessThanOrEqual(2_000);
  });
});
