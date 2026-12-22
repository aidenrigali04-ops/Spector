import { describe, expect, it } from "vitest";
import { addedSince } from "./schema";
import {
  describeSuggestion,
  newSuggestionId,
  suggestionColor,
  SUGGESTION_COLORS,
  suggestionKind,
  suggestionMadeAt,
  suggestionQuote,
} from "./suggestions";

/*
 * Suggestions as their cards say them: an id that says when it was made, what each one does in Google Docs'
 * words, one color per author, and the schema number a document holding them needs.
 */

describe("suggestion ids", () => {
  it("say when the suggestion was made, and start with a letter", () => {
    const at = Date.UTC(2026, 11, 21, 15, 4);
    const id = newSuggestionId(at, () => 0.5);
    expect(id).toMatch(/^s\.[0-9a-z]+\.[0-9a-z]{6}$/);
    expect(suggestionMadeAt(id)?.getTime()).toBe(at);
    expect(newSuggestionId(at, () => 0)).not.toBe(newSuggestionId(at, () => 0.999));
  });

  it("say nothing for an id made elsewhere", () => {
    expect(suggestionMadeAt(3)).toBeNull();
    expect(suggestionMadeAt("3")).toBeNull();
    expect(suggestionMadeAt("s.zz")).toBeNull();
    expect(suggestionMadeAt(null)).toBeNull();
  });
});

describe("what a suggestion's card says", () => {
  const change = (inserted = "", deleted = "", settings: string[] = []) => ({ inserted, deleted, settings });

  it("adds, deletes or replaces text", () => {
    expect(describeSuggestion(change("monthly"))).toBe("Add: “monthly”");
    expect(describeSuggestion(change("", "quarterly"))).toBe("Delete: “quarterly”");
    expect(describeSuggestion(change("monthly", "quarterly"))).toBe("Replace: “quarterly” with “monthly”");
    expect(suggestionKind(change("monthly", "quarterly"))).toBe("replace");
  });

  it("calls the same text taken out and put back a change of format", () => {
    expect(suggestionKind(change("rent", "rent"))).toBe("format");
    expect(describeSuggestion(change("rent", "rent"))).toBe("Format: “rent”");
    expect(describeSuggestion(change("", "", ["textAlign"]))).toBe("Format: alignment");
    expect(describeSuggestion(change("", "", ["spaceBefore", "spaceAfter"]))).toBe("Format: spacing");
    expect(describeSuggestion(change("", "", ["someNewThing"]))).toBe("Format: some new thing");
  });

  it("names a line break that has no text", () => {
    expect(describeSuggestion({ ...change(), lines: { added: true, removed: false } })).toBe(
      "Add: a line break",
    );
    expect(describeSuggestion({ ...change(), lines: { added: false, removed: true } })).toBe(
      "Delete: a line break",
    );
  });

  it("quotes text on one line, at most 80 characters", () => {
    expect(suggestionQuote("a\n  b")).toBe("a b");
    const long = suggestionQuote("word ".repeat(40));
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("suggestion colors", () => {
  it("give each author one color, from the palette", () => {
    const a = suggestionColor("8b1c0e5e-0000-4000-8000-000000000001");
    expect(SUGGESTION_COLORS).toContain(a);
    expect(suggestionColor("8b1c0e5e-0000-4000-8000-000000000001")).toBe(a);
    expect(suggestionColor(null)).toBe(SUGGESTION_COLORS[0]);
  });
});

describe("a document with suggestions", () => {
  it("needs a build that knows them, on text or on a paragraph", () => {
    const onText = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "rent", marks: [{ type: "insertion", attrs: { id: "s.1.aaaaaa" } }] }],
        },
      ],
    };
    const onParagraph = {
      type: "doc",
      content: [{ type: "paragraph", marks: [{ type: "deletion", attrs: { id: "s.1.aaaaaa" } }] }],
    };
    expect(addedSince(4, onText)).toEqual(["suggestions"]);
    expect(addedSince(4, onParagraph)).toEqual(["suggestions"]);
    expect(addedSince(5, onText)).toEqual([]);
    expect(addedSince(4, { type: "doc", content: [{ type: "paragraph" }] })).toEqual([]);
  });
});
