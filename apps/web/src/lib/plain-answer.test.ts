import { describe, expect, it } from "vitest";
import { plainAnswerText } from "./plain-answer";

describe("an answer as plain lines", () => {
  it("drops bullet markers, heading hashes, bold markers and rule lines, keeping every word", () => {
    const text = [
      "## Summary",
      "The lease ends on March 1.",
      "",
      "What's in it:",
      "- Rent: $4,000 a month.",
      "* **Term:** two years.",
      "  • Notice: 60 days.",
      "---",
      "One thing to decide: renew or not.",
    ].join("\n");
    expect(plainAnswerText(text)).toBe(
      [
        "Summary",
        "The lease ends on March 1.",
        "",
        "What's in it:",
        "Rent: $4,000 a month.",
        "Term: two years.",
        "Notice: 60 days.",
        "One thing to decide: renew or not.",
      ].join("\n"),
    );
  });

  it("keeps numbered steps, hyphenated words, minus signs and citations as written", () => {
    const text =
      "1. File the motion.\n2. Serve it.\nA well-known rule: -5 days. See Brown v. Board of Education, 347 U.S. 483 (1954).";
    expect(plainAnswerText(text)).toBe(text);
  });

  it("leaves a lone asterisk or an unfinished bold marker alone while the text streams", () => {
    expect(plainAnswerText("Section 2* applies. **Not yet clo")).toBe(
      "Section 2* applies. **Not yet clo",
    );
  });
});
