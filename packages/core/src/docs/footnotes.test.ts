import { describe, expect, it } from "vitest";
import { bold, doc, footnote, heading, numbered, para, type DocJSON } from "./build";
import { footnotesOf, footnoteText } from "./footnotes";
import { countWords, outlineOf } from "./outline";
import { addedSince, DOC_SCHEMA } from "./schema";
import { bodyText, inlineText } from "./text";

/*
 * Footnotes in a document's content (Task 17): their order, which is their numbers, tables included; and where
 * their text counts. It's searched, on its own line after its block's, and is never in a heading's words, a
 * preview or a word count.
 */

const cell = (type: "tableCell" | "tableHeader", ...content: DocJSON[]): DocJSON => ({
  type,
  content,
});
const row = (...content: DocJSON[]): DocJSON => ({ type: "tableRow", content });

const agreement = doc(
  heading(1, "Fees"),
  para("The fee is fixed", footnote("See Schedule A."), "."),
  {
    type: "table",
    content: [
      row(
        cell("tableHeader", para("Item", footnote("As invoiced."))),
        cell("tableHeader", para("Due")),
      ),
      row(
        cell("tableCell", para("Retainer")),
        cell("tableCell", para("On signing", footnote("Or within ", bold("ten"), " days."))),
      ),
    ],
  },
  numbered(["First", "Second"]),
  para("No later", footnote("Time is of the essence."), " than ", footnote()),
);

describe("footnotesOf", () => {
  it("numbers the notes from 1 in the document's order, a table's cell by cell", () => {
    expect(footnotesOf(agreement).map(({ number, node }) => [number, footnoteText(node)])).toEqual([
      [1, "See Schedule A."],
      [2, "As invoiced."],
      [3, "Or within ten days."],
      [4, "Time is of the essence."],
      [5, ""],
    ]);
  });

  it("is empty with no notes", () => {
    expect(footnotesOf(doc(para("None.")))).toEqual([]);
  });
});

describe("a note's text", () => {
  it("is searched, on its own line after its block's", () => {
    expect(bodyText(agreement)).toBe(
      [
        "Fees",
        "The fee is fixed.",
        "See Schedule A.",
        "Item",
        "As invoiced.",
        "Due",
        "Retainer",
        "On signing",
        "Or within ten days.",
        "First",
        "Second",
        "No later than ",
        "Time is of the essence.",
      ].join("\n"),
    );
  });

  it("keeps its line breaks, and a block with nothing but a note is the note's line", () => {
    const note = footnote("One", { type: "hardBreak" }, "two");
    expect(bodyText(doc(para("a"), para(note), para("b")))).toBe("a\nOne\ntwo\nb");
  });

  it("isn't in its block's words: the outline, a preview and the word count leave it out", () => {
    const titled = doc({
      type: "heading",
      attrs: { level: 1 },
      content: [
        { type: "text", text: "Term" },
        footnote("Defined in section 2."),
        { type: "text", text: " of it" },
      ],
    });
    expect(inlineText(titled.content![0]!)).toBe("Term of it");
    expect(outlineOf(titled).map((h) => h.text)).toEqual(["Term of it"]);
    expect(countWords(inlineText(titled.content![0]!)).words).toBe(3);
    expect(bodyText(titled, { footnotes: false })).toBe("Term of it");
  });
});

describe("what a build that knows an older schema is missing", () => {
  it("is named when the document holds it", () => {
    expect(addedSince(undefined, agreement)).toEqual(["footnotes"]);
    expect(addedSince(1, agreement)).toEqual(["footnotes"]);
    expect(addedSince(1, doc(para("Plain.")))).toEqual([]);
    expect(addedSince(DOC_SCHEMA, agreement)).toEqual([]);
  });
});
