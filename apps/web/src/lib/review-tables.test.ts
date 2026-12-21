import { describe, expect, it } from "vitest";
import { answerProblem, formatAnswer } from "./review-tables";

describe("review table answers", () => {
  it("say why an answer doesn't fit its question, the way the database refuses it", () => {
    expect(answerProblem("yes_no", "Yes", null)).toBeNull();
    expect(answerProblem("yes_no", "maybe", null)).toBe("Answer yes or no.");
    expect(answerProblem("number", "12,000", null)).toMatch(/without commas/);
    expect(answerProblem("number", "-12.5", null)).toBeNull();
    expect(answerProblem("date", "2026-02-30", null)).toBe("Enter a date.");
    expect(answerProblem("date", "2026-02-28", null)).toBeNull();
    expect(answerProblem("choice", "Texas", ["Delaware"])).toMatch(/choices/);
    expect(answerProblem("text", "   ", null)).toBeNull();
  });

  it("show yes/no and dates in words", () => {
    expect(formatAnswer("yes_no", "yes")).toBe("Yes");
    expect(formatAnswer("date", "2026-03-01")).toBe("Mar 1, 2026");
    expect(formatAnswer("number", "12.50")).toBe("12.50");
  });
});
