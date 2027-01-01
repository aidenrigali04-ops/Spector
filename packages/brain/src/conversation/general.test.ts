import { UNVERIFIED_QUOTE_MARK } from "@spector/core";
import { describe, expect, it } from "vitest";
import { holdQuotes, quoteSources } from "./general";
import { context } from "./test-support";

const MINE = "The tenant shall pay the rent on the first day of each month, without deduction.";
const M = UNVERIFIED_QUOTE_MARK;

describe("holdQuotes: every quotation style, held to the member's own words", () => {
  it.each([
    ["straight double", '"the rent is due on the fifth day"'],
    ["curly double", "“the rent is due on the fifth day”"],
    ["straight single", "'the rent is due on the fifth day'"],
    ["curly single", "‘the rent is due on the fifth day’"],
    ["across a line break", '"the rent is due\non the fifth day"'],
  ])("marks a %s quotation nothing holds", (_style, quoted) => {
    const out = holdQuotes(`It says ${quoted}, so pay late.`, [MINE]);
    expect(out.quotes).toEqual([{ text: "the rent is due on the fifth day", found: false }]);
    expect(out.text).toBe(`It says ${quoted} ${M}, so pay late.`);
  });

  it.each([
    ["straight double", '"The tenant shall pay the rent"'],
    ["curly double", "“The tenant shall pay the rent”"],
    ["straight single", "'The tenant shall pay the rent'"],
    ["curly single", "‘The tenant shall pay the rent’"],
    ["across a line break", '"The tenant shall\npay the rent"'],
    ["with an ellipsis and closing punctuation", '"The tenant shall pay … without deduction."'],
  ])("keeps a %s quotation the member wrote", (_style, quoted) => {
    const text = `It says ${quoted} and that is all.`;
    const out = holdQuotes(text, [MINE]);
    expect(out.quotes.map((q) => q.found)).toEqual([true]);
    expect(out.text).toBe(text);
  });

  it("treats any blockquote as a quotation, whatever its length, and marks it at its end", () => {
    const text = "Your clause:\n\n> The tenant shall pay the rent\n> on the first day of each month\n\nShort:\n\n> Pay on time.\n\nDone.";
    const out = holdQuotes(text, [MINE]);
    expect(out.quotes).toEqual([
      { text: "The tenant shall pay the rent on the first day of each month", found: true },
      { text: "Pay on time.", found: false },
    ]);
    expect(out.text).toBe(`Your clause:\n\n> The tenant shall pay the rent\n> on the first day of each month\n\nShort:\n\n> Pay on time. ${M}\n\nDone.`);
  });

  it("a quotation inside a blockquote is the blockquote's, not a second one", () => {
    const out = holdQuotes('> "Rent is payable weekly in advance."', [MINE]);
    expect(out.quotes).toEqual([{ text: "Rent is payable weekly in advance.", found: false }]);
    expect(out.text).toBe(`> "Rent is payable weekly in advance." ${M}`);
  });

  it("an apostrophe is not a quotation mark, inside a single-quoted passage or out of it", () => {
    const text = "The tenant's duty: 'the landlord's agent may enter at noon' isn't in it, and the lawyers' fees aren't either.";
    const out = holdQuotes(text, [MINE]);
    expect(out.quotes).toEqual([{ text: "the landlord's agent may enter at noon", found: false }]);
  });

  it("reads elisions and plural possessives as apostrophes, not as a quotation", () => {
    const text = "In the '90s the courts were slow, and the defendants' counsel disagreed.";
    expect(holdQuotes(text, [MINE])).toEqual({ text, quotes: [] });
  });

  it("scans in linear time: a long text of unclosed openers takes no time", () => {
    const text = ["‘a ".repeat(60_000), "“a ".repeat(60_000), " 'a".repeat(60_000), '"a '.repeat(1)].join("\n");
    const started = performance.now();
    holdQuotes(text, [MINE]);
    expect(performance.now() - started).toBeLessThan(1_500);
  });

  it("leaves short inline quotations (terms) alone and never removes anything", () => {
    const text = 'Use "shall", not "must"; "of the essence" is a term of art.';
    expect(holdQuotes(text, [MINE])).toEqual({ text, quotes: [] });
  });

  it("never pairs quotation marks across a paragraph break", () => {
    const text = 'He wrote "yes\n\nthen the tenant shall pay rent" later.';
    expect(holdQuotes(text, [MINE]).quotes).toEqual([]);
  });

  it("with nothing to compare against, every quotation is marked", () => {
    const out = holdQuotes('"Congress shall make no law respecting religion."', []);
    expect(out.quotes).toEqual([{ text: "Congress shall make no law respecting religion.", found: false }]);
  });
});

describe("holdQuotes: capitals", () => {
  it("finds the member's words quoted back with a capital, and still marks words they never wrote", () => {
    const mine = "add a task to review the rent schedule for the lease";
    expect(holdQuotes('A task: "Review the rent schedule for the lease" would be added.', [mine]).text).not.toContain("[quote not checked]");
    expect(holdQuotes('A task: "Review the rent roll for the lease" would be added.', [mine]).text).toContain("[quote not checked]");
  });
});

describe("quoteSources", () => {
  it("is the member's message, notes and earlier messages; never a document or Spector's own answers", () => {
    const ctx = context({
      documents: [{ name: "lease.txt", text: "DOCUMENT TEXT" }],
      memories: ["NOTE"],
      history: {
        summary: "SUMMARY",
        turns: [
          { role: "user", text: "EARLIER" },
          { role: "assistant", text: "SPECTOR SAID" },
        ],
      },
    });
    expect(quoteSources("NOW", ctx)).toEqual(["NOW", "NOTE", "EARLIER"]);
  });
});
