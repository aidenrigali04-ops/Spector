import { describe, expect, it } from "vitest";
import { cleanSuggestions, MAX_SUGGESTIONS, SUGGESTION_MAX_CHARS, Suggestions } from "./suggestions";

describe("cleanSuggestions", () => {
  it("tidies list markers, numbers, wrapping quotation marks and spaces", () => {
    expect(cleanSuggestions(["- Draft the notice", "2. When does  it end?", "“Can the tenant renew?”"])).toEqual([
      "Draft the notice",
      "When does it end?",
      "Can the tenant renew?",
    ]);
  });

  it("keeps at most four, each at most seventy characters", () => {
    const long = "x".repeat(SUGGESTION_MAX_CHARS + 1);
    const out = cleanSuggestions([long, "One", "Two", "Three", "Four", "Five"]);
    expect(out).toEqual(["One", "Two", "Three", "Four"]);
    expect(out).toHaveLength(MAX_SUGGESTIONS);
  });

  it("drops repeats (case and punctuation aside) and the member's own message", () => {
    expect(cleanSuggestions(["Draft the notice", "draft the notice.", "When does the lease end"], { avoid: ["When does the lease end?"] })).toEqual([
      "Draft the notice",
    ]);
  });

  it("drops filler, good-law questions, dashes, markdown, links, emoji and non-text", () => {
    const bad = [
      "Tell me more",
      "Can you elaborate?",
      "Is Roe still good law?",
      "Is this case still valid?",
      "Draft it — short",
      "**Draft** it",
      "See https://example.com",
      "Draft it 🚀",
      42,
      "",
    ];
    expect(cleanSuggestions(bad)).toEqual([]);
  });

  it("the stream schema accepts what it keeps", () => {
    expect(Suggestions.safeParse(cleanSuggestions(["Draft the notice", "When does it end?"])).success).toBe(true);
    expect(Suggestions.safeParse(["a", "b", "c", "d", "e"]).success).toBe(false);
  });
});
