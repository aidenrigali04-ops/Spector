import { describe, expect, it } from "vitest";
import { bullets, doc, heading, para, type DocJSON } from "./build";
import { countWords, outlineOf } from "./outline";

/* Google Docs' outline (the Title and Heading 1 to 3) and its word count. */

const styled = (namedStyle: string, text: string): DocJSON => ({
  type: "paragraph",
  attrs: { namedStyle },
  content: [{ type: "text", text }],
});

describe("outlineOf", () => {
  it("lists the Title and Heading 1 to 3 in order, each with its level and its place among the text blocks", () => {
    const content = doc(
      styled("title", "Services agreement"),
      para("Between the parties."),
      heading(1, "Definitions"),
      bullets(["one", "two"]),
      heading(2, "Services"),
      heading(3, "Fees"),
      para("The end."),
    );
    // Text blocks: the title 0, a paragraph 1, Heading 1 2, two list items 3 and 4, Heading 2 5, Heading 3 6.
    expect(outlineOf(content)).toEqual([
      { level: 0, text: "Services agreement", index: 0 },
      { level: 1, text: "Definitions", index: 2 },
      { level: 2, text: "Services", index: 5 },
      { level: 3, text: "Fees", index: 6 },
    ]);
  });

  it("is empty for a document with no headings, and for an empty one", () => {
    expect(outlineOf(doc(para("Just text."), bullets(["a", "b"]), para("More text.")))).toEqual([]);
    expect(outlineOf(doc())).toEqual([]);
    expect(outlineOf({ type: "doc" })).toEqual([]);
  });

  it("skips a heading with only whitespace, and still counts it as a block", () => {
    const content = doc(
      heading(1, "   "),
      { type: "heading", attrs: { level: 2 } },
      { type: "heading", attrs: { level: 2 }, content: [{ type: "hardBreak" }] },
      heading(2, "Notice"),
    );
    expect(outlineOf(content)).toEqual([{ level: 2, text: "Notice", index: 3 }]);
  });

  it("puts a heading's words on one line: a hard break or a run of spaces is one space, with a chip's label", () => {
    const content = doc({
      type: "heading",
      attrs: { level: 1 },
      content: [
        { type: "text", text: "  Notice to " },
        { type: "mention", attrs: { label: "Coastline Freight" } },
        { type: "hardBreak" },
        { type: "text", text: "and   cure  " },
      ],
    });
    expect(outlineOf(content)).toEqual([
      { level: 1, text: "Notice to Coastline Freight and cure", index: 0 },
    ]);
  });

  it("leaves out Subtitle and Normal text", () => {
    const content = doc(
      styled("subtitle", "A subtitle"),
      styled("normal", "Normal"),
      para("Plain"),
    );
    expect(outlineOf(content)).toEqual([]);
  });

  it("finds a heading inside a quote or a list item, counting the blocks around it", () => {
    const content = doc(para("First."), {
      type: "blockquote",
      content: [para("Quoted."), heading(2, "Quoted heading")],
    });
    expect(outlineOf(content)).toEqual([{ level: 2, text: "Quoted heading", index: 2 }]);
  });

  it("takes a heading level outside 1 to 3 as the nearest of them", () => {
    const content = doc(
      { type: "heading", attrs: { level: 5 }, content: [{ type: "text", text: "Deep" }] },
      { type: "heading", content: [{ type: "text", text: "No level" }] },
    );
    expect(outlineOf(content)).toEqual([
      { level: 3, text: "Deep", index: 0 },
      { level: 1, text: "No level", index: 1 },
    ]);
  });
});

describe("countWords", () => {
  it("counts nothing in empty text", () => {
    expect(countWords("")).toEqual({ words: 0, characters: 0, charactersNoSpaces: 0 });
    expect(countWords("  \n\t ")).toEqual({ words: 0, characters: 4, charactersNoSpaces: 0 });
  });

  it("counts a hyphenated word and a contraction once", () => {
    expect(countWords("A well-known party’s counsel didn't object.").words).toBe(6);
    expect(countWords("state-of-the-art").words).toBe(1);
  });

  it("counts numbers as words", () => {
    expect(countWords("Pay $1,250.00 by 12/31/2026, in 3 parts.").words).toBe(7);
    expect(countWords("2026").words).toBe(1);
  });

  it("splits words at an em dash or an en dash between them", () => {
    expect(countWords("The tenant—not the landlord—pays.").words).toBe(6);
    expect(countWords("pages 10–12").words).toBe(3);
    expect(countWords("before — after").words).toBe(2);
  });

  it("doesn't count a run of punctuation as a word", () => {
    expect(countWords("Wait ... what?! - § * * * !!!").words).toBe(2);
    expect(countWords("— – ...").words).toBe(0);
  });

  it("counts characters with spaces and without, leaving out the breaks between lines", () => {
    expect(countWords("Hello world\nBye")).toEqual({
      words: 3,
      characters: 14,
      charactersNoSpaces: 13,
    });
  });

  it("counts an accented letter or an emoji as one character", () => {
    expect(countWords("café 👍")).toEqual({ words: 1, characters: 6, charactersNoSpaces: 5 });
  });
});
