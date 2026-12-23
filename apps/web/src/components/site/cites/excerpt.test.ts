import { describe, expect, it } from "vitest";
import rows from "./books-data.json";
import { shelve } from "./books";
import { excerpts, pieces, tally } from "./excerpt";
import { readBrief } from "./read";

const shelves = shelve(rows as (string | number)[][]);
const shown = (text: string) => excerpts(text, readBrief(text, shelves));

describe("excerpts", () => {
  it("gives a short brief back whole, cut at its citations", () => {
    const text = "The claim is timely. The limit is tolled. Roe v. Wade, 410 U.S. 113, 120 (1973); Smith v. Jones, 925 F.3d 1000 (9th Cir. 2019) (en banc). A longer limit may apply.\n\nThe second point is shorter. Brown v. Board, 347 U.S. 483 (1954).";
    expect(shown(text)).toEqual([
      { of: 0, lead: "The claim is timely. The limit is tolled.", cut: false, opens: true, words: "Roe v. Wade, 410 U.S. 113, 120 (1973)", tail: ";" },
      { of: 1, lead: "", cut: false, opens: false, words: "Smith v. Jones, 925 F.3d 1000 (9th Cir. 2019)", tail: "" },
      { of: 2, lead: "The second point is shorter.", cut: false, opens: true, words: "Brown v. Board, 347 U.S. 483 (1954)", tail: "." },
    ]);
  });

  it("keeps the last sentences of a long argument", () => {
    const filler = "This sentence is here to take up room in the paragraph and says nothing else at all. ".repeat(6);
    const [only] = shown(`${filler}The rule is settled, as the court has said more than once. Roe v. Wade, 410 U.S. 113 (1973).`);
    expect(only!.cut).toBe(true);
    expect(only!.opens).toBe(false);
    expect(only!.lead.length).toBeLessThanOrEqual(260);
    expect(only!.lead).toMatch(/^This sentence .*more than once\.$/);
  });

  it("cuts a sentence with no end in sight at a word", () => {
    const [only] = shown(`${"and another thing ".repeat(30)}as held in Roe v. Wade, 410 U.S. 113 (1973).`);
    expect(only!.cut).toBe(true);
    expect(only!.lead).toMatch(/^(?:and|another|thing) .*as held in$/);
  });

  it("shows where the brief argues from a case, not its table of authorities", () => {
    const text =
      "TABLE OF AUTHORITIES\n\nBrown v. Board, 347 U.S. 483 (1954) ............ 4, 7\n\nRoe v. Wade, 410 U.S. 113 (1973)\t2\n\nARGUMENT\n\nThe first point. Roe v. Wade, 410 U.S. 113 (1973). The second point. Brown v. Board, 347 U.S. 483, 490 (1954).";
    expect(shown(text).map((e) => [e.of, e.lead, e.words])).toEqual([
      [1, "The first point.", "Roe v. Wade, 410 U.S. 113 (1973)"],
      [0, "The second point.", "Brown v. Board, 347 U.S. 483, 490 (1954)"],
    ]);
  });
});

describe("pieces", () => {
  const cite = { name: "Roe v. Doe", volume: 821 };

  it("strikes a wrong year and writes the right one after it", () => {
    expect(pieces("Roe v. Doe, 821 F.2d 1147, 1165 (5th Cir. 1986)", cite, [{ what: "year", was: "1986", now: "1987" }])).toEqual([
      { text: "Roe v. Doe", name: true },
      { text: ", 821 F.2d 1147, 1165 (5th Cir. " },
      { text: "1986", now: "1987" },
      { text: ")" },
    ]);
  });

  it("strikes the first page, not a page of the same number later on, and a page outside the case", () => {
    const fixes = [
      { what: "page", was: "1165", now: "1147" },
      { what: "pin", was: "1300", now: "" },
    ] as const;
    expect(pieces("Roe v. Doe, 821 F.2d 1165, 1165, 1300 (5th Cir. 1987)", cite, [...fixes]).filter((p) => p.now !== undefined)).toEqual([
      { text: "1165", now: "1147" },
      { text: "1300", now: "" },
    ]);
    expect(pieces("Roe v. Doe, 821 F.2d 1165, 1165 (5th Cir. 1987)", cite, [fixes[0]])[1]!.text).toBe(", 821 F.2d ");
  });

  it("leaves the words alone when what it would correct isn't in them", () => {
    expect(pieces("Doe, 821 F.2d at 1150", { name: "Doe", volume: 821 }, [{ what: "year", was: "1986", now: "1987" }])).toEqual([{ text: "Doe", name: true }, { text: ", 821 F.2d at 1150" }]);
  });
});

describe("tally", () => {
  it("counts in a sentence", () => {
    expect(tally(["wrong", "wrong", "wrong", "right", "ask", "fix"])).toBe("Of 6 citations, 3 aren’t where the brief says, 1 needs a correction, 1 is for you to look up and 1 is right.");
    expect(tally(["right", "right"])).toBe("Both citations are right.");
    expect(tally(["right", "right", "right"])).toBe("All 3 citations are right.");
    expect(tally(["wrong"])).toBe("The one citation isn’t where the brief says.");
  });
});
