import { getSchema, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { describe, expect, it } from "vitest";
import { textIndex, toDocRange, toTextOffset } from "./text-index";

/*
 * The text find searches, and the way back to the document: each paragraph, heading and list item is
 * a line, a hard break is a line break, and every character of a line is one place in the document.
 */

const schema = getSchema([StarterKit]);
const text = (value: string, marks?: string[]) => ({
  type: "text",
  text: value,
  ...(marks ? { marks: marks.map((type) => ({ type })) } : {}),
});

const doc = schema.nodeFromJSON({
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [text("Notice")] },
    {
      type: "paragraph",
      content: [text("First line"), { type: "hardBreak" }, text("second "), text("bold", ["bold"])],
    },
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [{ type: "paragraph", content: [text("an item")] }] },
        {
          type: "listItem",
          content: [
            { type: "paragraph", content: [text("nested")] },
            {
              type: "bulletList",
              content: [
                { type: "listItem", content: [{ type: "paragraph", content: [text("deeper")] }] },
              ],
            },
          ],
        },
      ],
    },
    { type: "paragraph" },
    { type: "horizontalRule" },
    { type: "paragraph", content: [text("The end.")] },
  ],
});

/** The document's own text between two positions, a hard break read as a line break. */
const docText = (from: number, to: number) => doc.textBetween(from, to, "|", "\n");

describe("textIndex", () => {
  const index = textIndex(doc);

  it("is each text block's text on its own line, a hard break a line break, in document order", () => {
    expect(index.text).toBe("Notice\nFirst line\nsecond bold\nan item\nnested\ndeeper\n\nThe end.");
    expect(index.blocks.map((b) => index.text.slice(b.start, b.end))).toEqual([
      "Notice",
      "First line\nsecond bold",
      "an item",
      "nested",
      "deeper",
      "",
      "The end.",
    ]);
  });

  it("maps every character of every line to the same character in the document", () => {
    for (const block of index.blocks) {
      for (let at = block.start; at < block.end; at++) {
        const range = toDocRange(index, at, at + 1);
        expect(range).not.toBeNull();
        expect(docText(range!.from, range!.to)).toBe(index.text[at]);
        expect(toTextOffset(index, range!.from)).toBe(at);
      }
    }
  });

  it("maps a match in a heading, a list item, across a hard break and across marks", () => {
    const at = (word: string) => index.text.indexOf(word);
    for (const word of ["Notice", "an item", "deeper", "line\nsecond", "second bold", "end."]) {
      const range = toDocRange(index, at(word), at(word) + word.length);
      expect(range).not.toBeNull();
      expect(docText(range!.from, range!.to)).toBe(word);
    }
  });

  it("has no way back for a range that runs from one block into the next", () => {
    const from = index.text.indexOf("Notice");
    expect(toDocRange(index, from, from + "Notice\nFirst".length)).toBeNull();
    // The break between two blocks belongs to neither.
    expect(toDocRange(index, from + 6, from + 7)).toBeNull();
    expect(toDocRange(index, -1, 2)).toBeNull();
    expect(toDocRange(index, index.text.length, index.text.length + 1)).toBeNull();
  });

  it("has no text place for a position outside any text block", () => {
    expect(toTextOffset(index, 0)).toBeNull();
    expect(toTextOffset(index, doc.content.size)).toBeNull();
  });

  it("is made once per document", () => {
    expect(textIndex(doc)).toBe(index);
  });
});

/** A chip as Task 12 will have it: an inline atom, one place in the document. */
const Chip = Node.create({
  name: "chip",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ label: { default: "" } }),
  parseHTML: () => [{ tag: "span[data-chip]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", { ...HTMLAttributes, "data-chip": "" }],
});

describe("textIndex with a chip and a code block", () => {
  const withChip = getSchema([StarterKit, Chip]).nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [text("Pay "), { type: "chip", attrs: { label: "Acme" } }, text(" now")],
      },
      { type: "codeBlock", content: [text("let a;\nlet b;")] },
    ],
  });
  const index = textIndex(withChip);
  const back = (word: string) => {
    const at = index.text.indexOf(word);
    return toDocRange(index, at, at + word.length)!;
  };

  it("is one stand-in character for an inline node that isn't text, and keeps a code block's line breaks", () => {
    expect(index.text).toBe("Pay ￼ now\nlet a;\nlet b;");
  });

  it("maps the text after a chip back past it, and the stand-in to the chip itself", () => {
    const now = back("now");
    expect(withChip.textBetween(now.from, now.to)).toBe("now");
    const chip = back("￼");
    expect(chip.to - chip.from).toBe(1);
    expect(withChip.nodeAt(chip.from)?.type.name).toBe("chip");
  });

  it("maps a line inside a code block, after its own line break", () => {
    const line = back("let b;");
    expect(withChip.textBetween(line.from, line.to)).toBe("let b;");
    expect(toTextOffset(index, line.from)).toBe(index.text.indexOf("let b;"));
  });
});
