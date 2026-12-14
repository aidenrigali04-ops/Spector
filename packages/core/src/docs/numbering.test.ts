import { describe, expect, it } from "vitest";
import { doc, heading, para, type DocJSON } from "./build";
import {
  MAX_LEVEL,
  NUMBERING_SAMPLES,
  NUMBERING_SCHEMES,
  levelLabel,
  numberDocument,
  parseScheme,
  parseStart,
  type NumberingScheme,
} from "./numbering";
import { outlineOf } from "./outline";
import { inlineText } from "./text";

/*
 * Legal numbering: every label is computed from the document's structure, never stored in its text.
 * The four schemes to nine levels, restart and continue, bullets and numbers inside each other,
 * heading numbering (a skipped level counts from 1), lists under numbered headings, and a long list.
 */

type Attrs = Record<string, unknown>;

/** A list item: its paragraph, then any lists nested in it. */
const li = (text: string, ...nested: DocJSON[]): DocJSON => ({
  type: "listItem",
  content: [para(text), ...nested],
});
const ol = (attrs: Attrs, ...items: DocJSON[]): DocJSON => ({
  type: "orderedList",
  attrs,
  content: items,
});
const ul = (...items: DocJSON[]): DocJSON => ({ type: "bulletList", content: items });
const withHeadings = (scheme: NumberingScheme | null, ...blocks: DocJSON[]): DocJSON => ({
  type: "doc",
  attrs: { headingNumbering: scheme },
  content: blocks,
});

/** Each numbered block as "label text": an item by its first paragraph, a heading by its own text. */
function labels(content: DocJSON): string[] {
  return numberDocument(content).map((block) => {
    const text = block.kind === "heading" ? block.at : block.at.content?.[0];
    return `${block.label} ${text ? inlineText(text) : ""}`;
  });
}

/** Counters [1], [1, 2], [1, 2, 3] … to nine levels: each level's own count is its level. */
const deepening = (scheme: NumberingScheme) =>
  Array.from({ length: MAX_LEVEL }, (_, i) =>
    levelLabel(
      scheme,
      Array.from({ length: i + 1 }, (_, j) => j + 1),
    ),
  );

describe("levelLabel", () => {
  it("numbers every scheme to nine levels, past its own levels repeating its last cycle", () => {
    expect(deepening("decimal")).toEqual([
      "1.",
      "b.",
      "iii.",
      "4.",
      "e.",
      "vi.",
      "7.",
      "h.",
      "ix.",
    ]);
    expect(deepening("legal")).toEqual([
      "1.",
      "1.2",
      "(c)",
      "(iv)",
      "(E)",
      "(6)",
      "(g)",
      "(viii)",
      "(I)",
    ]);
    expect(deepening("multilevel")).toEqual([
      "1.",
      "1.2.",
      "1.2.3.",
      "1.2.3.4.",
      "1.2.3.4.5.",
      "1.2.3.4.5.6.",
      "1.2.3.4.5.6.7.",
      "1.2.3.4.5.6.7.8.",
      "1.2.3.4.5.6.7.8.9.",
    ]);
    expect(deepening("outline")).toEqual([
      "I.",
      "B.",
      "3.",
      "d.",
      "(5)",
      "(f)",
      "(7)",
      "(h)",
      "(9)",
    ]);
  });

  it("reads deeper counters to the ninth level", () => {
    expect(levelLabel("legal", [1, 1, 1, 1, 1, 1, 1, 1, 2, 5])).toBe("(B)");
    expect(levelLabel("decimal", [])).toBe("1.");
  });

  it("counts letters past z as Google Docs does, and Roman numerals to 3,999", () => {
    const alpha = (n: number) => levelLabel("decimal", [1, n]);
    expect([alpha(26), alpha(27), alpha(52), alpha(53)]).toEqual(["z.", "aa.", "zz.", "aaa."]);
    // Past ten letters, the number.
    expect(alpha(261)).toBe("261.");
    const roman = (n: number) => levelLabel("decimal", [1, 1, n]);
    expect([roman(4), roman(9), roman(40), roman(1999), roman(3999), roman(4000)]).toEqual([
      "iv.",
      "ix.",
      "xl.",
      "mcmxcix.",
      "mmmcmxcix.",
      "4000.",
    ]);
    expect(levelLabel("outline", [14])).toBe("XIV.");
  });

  it("has each scheme's name and its first three levels for the menus", () => {
    expect(NUMBERING_SCHEMES).toEqual([
      { id: "decimal", label: "Decimal", sample: "1. a. i." },
      { id: "legal", label: "Legal", sample: "1. 1.1 (a)" },
      { id: "multilevel", label: "Multilevel", sample: "1. 1.1. 1.1.1." },
      { id: "outline", label: "Outline", sample: "I. A. 1." },
    ]);
    expect(NUMBERING_SAMPLES.legal).toBe("1. 1.1 (a)");
  });
});

describe("parseScheme and parseStart", () => {
  it("keep only what they know", () => {
    expect(parseScheme("legal")).toBe("legal");
    for (const bad of [null, undefined, "", "Legal", "roman", 1])
      expect(parseScheme(bad)).toBeNull();
    expect(parseStart(1)).toBe(1);
    expect(parseStart(12)).toBe(12);
    for (const bad of [null, 0, -1, 1.5, "3", Number.NaN, 1_000_000])
      expect(parseStart(bad)).toBeNull();
  });
});

describe("numberDocument", () => {
  it("numbers a list with no scheme as decimal, and a nested list at its outer list's next level", () => {
    expect(labels(doc(ol({}, li("A"), li("B", ol({}, li("B1"), li("B2"))), li("C"))))).toEqual([
      "1. A",
      "2. B",
      "a. B1",
      "b. B2",
      "3. C",
    ]);
    // A nested list's own scheme is its outer list's: Tab makes 1.1 into (a) in a legal list.
    expect(
      labels(
        doc(
          ol(
            { scheme: "legal" },
            li("A", ol({}, li("A1"), li("A2", ol({ scheme: "outline" }, li("A2x"))))),
            li("B", ol({}, li("B1"))),
          ),
        ),
      ),
    ).toEqual(["1. A", "1.1 A1", "1.2 A2", "(a) A2x", "2. B", "2.1 B1"]);
    // A stored scheme this code doesn't know is decimal.
    expect(labels(doc(ol({ scheme: "klingon" }, li("A"))))).toEqual(["1. A"]);
  });

  it("numbers past the ninth level as the ninth, on its counter", () => {
    let list = ol({}, li("level 11"));
    for (let level = 10; level >= 1; level--) list = ol({}, li(`level ${level}`, list));
    const found = numberDocument(doc(list));
    expect(found.map((b) => b.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9]);
    expect(found.map((b) => b.label).slice(-3)).toEqual(["i.", "ii.", "iii."]);
  });

  it("restarts a list at its start, whether or not it continues", () => {
    expect(
      labels(
        doc(
          ol({}, li("a"), li("b")),
          para("Between."),
          ol({ start: 1 }, li("c")),
          ol({ start: 5 }, li("d"), li("e")),
          ol({ start: 7, continues: true }, li("f")),
        ),
      ),
    ).toEqual(["1. a", "2. b", "1. c", "5. d", "6. e", "7. f"]);
  });

  it("continues the previous list in its scheme across paragraphs and lists in another scheme", () => {
    expect(
      labels(
        doc(
          ol({ scheme: "legal" }, li("a", ol({}, li("a1"))), li("b")),
          para("A paragraph between."),
          ol({ scheme: "outline" }, li("x")),
          ol({ scheme: "legal", continues: true }, li("c", ol({}, li("c1")))),
          ol({ scheme: "outline", continues: true }, li("y")),
          ol({ scheme: "legal" }, li("fresh")),
        ),
      ),
    ).toEqual(["1. a", "1.1 a1", "2. b", "I. x", "3. c", "3.1 c1", "II. y", "1. fresh"]);
    // With no list before it, a continuing list starts at 1.
    expect(labels(doc(ol({ continues: true }, li("first"))))).toEqual(["1. first"]);
  });

  it("leaves bullets inside numbers out, and numbers a list inside bullets on its own", () => {
    expect(
      labels(
        doc(
          ol(
            {},
            li("one", ul(li("a bullet"), li("another", ol({}, li("inside a bullet"))))),
            li("two"),
          ),
          ul(li("bullet", ol({ scheme: "outline" }, li("x"), li("y")))),
        ),
      ),
    ).toEqual(["1. one", "1. inside a bullet", "2. two", "I. x", "II. y"]);
  });

  it("numbers headings when the document does, Title and Subtitle never", () => {
    const title: DocJSON = {
      type: "paragraph",
      attrs: { namedStyle: "title" },
      content: [{ type: "text", text: "Agreement" }],
    };
    const blocks = [title, heading(1, "Terms"), heading(2, "Fees"), heading(3, "Late fees")];
    expect(labels(withHeadings(null, ...blocks))).toEqual([]);
    expect(labels(doc(...blocks))).toEqual([]);
    expect(labels(withHeadings("legal", ...blocks))).toEqual([
      "1. Terms",
      "1.1 Fees",
      "(a) Late fees",
    ]);
    expect(labels(withHeadings("outline", ...blocks))).toEqual([
      "I. Terms",
      "A. Fees",
      "1. Late fees",
    ]);
  });

  it("counts a skipped heading level from 1 where the label shows it, and goes on from there", () => {
    const blocks = [
      heading(2, "Background"),
      heading(2, "Parties"),
      heading(1, "Terms"),
      heading(3, "Fees"),
      heading(2, "Payment"),
    ];
    expect(labels(withHeadings("legal", ...blocks))).toEqual([
      "1.1 Background",
      "1.2 Parties",
      "2. Terms",
      "(a) Fees",
      "2.1 Payment",
    ]);
    expect(labels(withHeadings("multilevel", heading(3, "Deep"), heading(1, "Top")))).toEqual([
      "1.1.1. Deep",
      "2. Top",
    ]);
    // Decimal's "a." doesn't show the level above, so nothing was counted there.
    expect(labels(withHeadings("decimal", heading(2, "Sub"), heading(1, "Top")))).toEqual([
      "a. Sub",
      "1. Top",
    ]);
  });

  it("numbers the lists under a numbered heading one level deeper, in the headings' scheme only", () => {
    expect(
      labels(
        withHeadings(
          "legal",
          ol({ scheme: "legal" }, li("before any heading")),
          heading(1, "Definitions"),
          ol({ scheme: "legal" }, li("a", ol({}, li("a-i"))), li("b")),
          para("A paragraph between."),
          ol({ scheme: "legal" }, li("c")),
          ol({}, li("decimal, on its own")),
          heading(2, "Scope"),
          ol({ scheme: "legal" }, li("d"), li("e")),
          ol({ scheme: "legal", start: 1 }, li("restarted")),
          heading(1, "Services"),
          ol({ scheme: "legal" }, li("f")),
        ),
      ),
    ).toEqual([
      "1. before any heading",
      "1. Definitions",
      "1.1 a",
      "(a) a-i",
      "1.2 b",
      "1.3 c",
      "1. decimal, on its own",
      // The next heading goes on from its section's lists: no number is used twice.
      "1.4 Scope",
      "(a) d",
      "(b) e",
      "(a) restarted",
      "2. Services",
      "2.1 f",
    ]);
  });

  it("numbers a list in a table cell on its own: nothing runs into a cell or across one", () => {
    const cell = (...blocks: DocJSON[]): DocJSON => ({ type: "tableCell", content: blocks });
    const header = (...blocks: DocJSON[]): DocJSON => ({ type: "tableHeader", content: blocks });
    const table = (...rows: DocJSON[][]): DocJSON => ({
      type: "table",
      content: rows.map((cells) => ({ type: "tableRow", content: cells })),
    });
    expect(
      labels(
        withHeadings(
          "legal",
          heading(1, "Payments"),
          ol({ scheme: "legal" }, li("a")),
          ol({ scheme: "outline" }, li("outline one")),
          table(
            [header(para("Party")), header(heading(2, "A heading in a cell"))],
            [
              cell(ol({ scheme: "legal" }, li("in a cell"), li("again"))),
              cell(ol({ scheme: "legal", continues: true }, li("next cell"))),
            ],
            [cell(ol({ scheme: "outline", continues: true }, li("outline in a cell"))), cell()],
          ),
          // After the table, the section and the lists go on as if it weren't there.
          ol({ scheme: "legal" }, li("b")),
          ol({ scheme: "outline", continues: true }, li("outline two")),
          heading(2, "Late fees"),
        ),
      ),
    ).toEqual([
      "1. Payments",
      "1.1 a",
      "I. outline one",
      // A cell's list numbers on its own, from 1, and doesn't continue another cell's.
      "1. in a cell",
      "2. again",
      "1. next cell",
      "I. outline in a cell",
      "1.2 b",
      "II. outline two",
      // A heading in a cell isn't numbered, and the headings outside go on without it.
      "1.3 Late fees",
    ]);
    // The outline still lists the heading in the cell, without a number.
    expect(
      outlineOf(
        withHeadings(
          "legal",
          heading(1, "Payments"),
          table([cell(heading(2, "In a cell"))]),
          heading(2, "Late fees"),
        ),
      ),
    ).toEqual([
      { level: 1, text: "Payments", index: 0, label: "1." },
      { level: 2, text: "In a cell", index: 1 },
      { level: 2, text: "Late fees", index: 2, label: "1.1" },
    ]);
  });

  it("numbers 10,000 items", () => {
    const items = Array.from({ length: 10_000 }, (_, i) => li(`Item ${i + 1}`));
    const found = numberDocument(doc(ol({ scheme: "multilevel" }, ...items)));
    expect(found).toHaveLength(10_000);
    expect(found.every((b, i) => b.label === `${i + 1}.`)).toBe(true);
    // Roman numerals stop at 3,999; past that, the number.
    expect(labels(doc(ol({ scheme: "outline" }, ...items))).slice(3997, 4000)).toEqual([
      "MMMCMXCVIII. Item 3998",
      "MMMCMXCIX. Item 3999",
      "4000. Item 4000",
    ]);
  });
});

describe("outlineOf with heading numbering", () => {
  it("gives each heading its number, an empty heading still counted", () => {
    expect(
      outlineOf(
        withHeadings(
          "legal",
          heading(1, "Terms"),
          ol({ scheme: "legal" }, li("one"), li("two")),
          heading(2, " "),
          heading(2, "Fees"),
        ),
      ),
    ).toEqual([
      { level: 1, text: "Terms", index: 0, label: "1." },
      { level: 2, text: "Fees", index: 4, label: "1.4" },
    ]);
    expect(outlineOf(doc(heading(1, "Terms")))).toEqual([{ level: 1, text: "Terms", index: 0 }]);
  });
});
