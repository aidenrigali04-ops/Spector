import { describe, expect, it } from "vitest";
import type { DocJSON } from "./build";
import { LONG_AGREEMENT_WORDS_PER_PAGE, longAgreement } from "./long-agreement";
import { numberDocument } from "./numbering";
import { countWords } from "./outline";
import { TEXT_BLOCK_TYPES, inlineText } from "./text";

/*
 * The long agreement the performance test types into: its size follows the pages asked for, the same
 * pages and seed give the same text, it's numbered, and 300 pages still save (the save route's limit
 * is 5,000,000 characters of JSON, server/docs/save.ts).
 */

/** Every block's text, uncut (bodyText stops at 200,000 characters). */
function allText(node: DocJSON): string {
  if (TEXT_BLOCK_TYPES.has(node.type ?? "")) return inlineText(node);
  return (node.content ?? []).map(allText).join("\n");
}

describe("longAgreement", () => {
  it("is about as many pages long as asked", () => {
    for (const pages of [1, 10, 300]) {
      const words = countWords(allText(longAgreement(pages))).words;
      expect(words / pages, `${pages} pages`).toBeGreaterThan(LONG_AGREEMENT_WORDS_PER_PAGE * 0.85);
      expect(words / pages, `${pages} pages`).toBeLessThan(LONG_AGREEMENT_WORDS_PER_PAGE * 1.3);
    }
  });

  it("is the same for the same pages and seed, and differs with the seed", () => {
    expect(JSON.stringify(longAgreement(20, 7))).toBe(JSON.stringify(longAgreement(20, 7)));
    expect(JSON.stringify(longAgreement(20, 7))).not.toBe(JSON.stringify(longAgreement(20, 8)));
    expect(longAgreement(20)).toEqual(longAgreement(20, 1));
  });

  it("numbers its articles, sections and clauses in the legal scheme", () => {
    const labels = numberDocument(longAgreement(5)).map((b) => b.label);
    expect(labels.slice(0, 9)).toEqual([
      "1.",
      "1.1",
      "(a)",
      "(b)",
      "(i)",
      "(ii)",
      "(c)",
      "(d)",
      "1.2",
    ]);
    expect(labels).toContain("2.");
  });

  it("has a schedule table every fifth page: a header row and four rows", () => {
    const tables = (longAgreement(300).content ?? []).filter((b) => b.type === "table");
    expect(tables).toHaveLength(60);
    for (const table of tables) {
      const rows = table.content ?? [];
      expect(rows.map((r) => r.content?.map((c) => c.type))).toEqual([
        ["tableHeader", "tableHeader", "tableHeader"],
        ["tableCell", "tableCell", "tableCell"],
        ["tableCell", "tableCell", "tableCell"],
        ["tableCell", "tableCell", "tableCell"],
        ["tableCell", "tableCell", "tableCell"],
      ]);
    }
    expect(allText(tables[0]!).split("\n").slice(0, 6)).toEqual([
      "Deliverable",
      "Due",
      "Fee",
      "Recovery test",
      "Day 365",
      "$4,500",
    ]);
  });

  it("still saves at 300 pages", () => {
    expect(JSON.stringify(longAgreement(300)).length).toBeLessThan(5_000_000);
  });

  it("has a footnote on each page's opening paragraph, and the same text without them", () => {
    const withNotes = longAgreement(14);
    const without = longAgreement(14, 1, { footnotes: false });
    const notes = JSON.stringify(withNotes).match(/"type":"footnote"/g) ?? [];
    expect(notes).toHaveLength(14);
    expect(JSON.stringify(without)).not.toContain('"footnote"');
    const strip = (node: DocJSON): DocJSON => ({
      ...node,
      ...(node.content
        ? { content: node.content.filter((c) => c.type !== "footnote").map(strip) }
        : {}),
    });
    expect(strip(withNotes)).toEqual(without);
  });
});
