import { describe, expect, it } from "vitest";
import { LEGAL_WORDS, isFirmWord, spellForm, spellKey, spellWords } from "./spelling";

const words = (text: string) => spellWords(text).map((w) => w.word);

describe("the words spelling checks", () => {
  it("are a paragraph's words, where they are in it", () => {
    const text = "The Licensor shall indemnfy the client’s officers.";
    expect(spellWords(text)).toEqual([
      { word: "The", from: 0, to: 3 },
      { word: "Licensor", from: 4, to: 12 },
      { word: "shall", from: 13, to: 18 },
      { word: "indemnfy", from: 19, to: 27 },
      { word: "the", from: 28, to: 31 },
      { word: "client’s", from: 32, to: 40 },
      { word: "officers", from: 41, to: 49 },
    ]);
    for (const w of spellWords(text)) expect(text.slice(w.from, w.to)).toBe(w.word);
  });

  it("leave out quotes, brackets and punctuation around a word", () => {
    expect(words('"Hereto," (see [Smith]); and—or… ‘notice’!')).toEqual([
      "Hereto",
      "see",
      "Smith",
      "and",
      "or",
      "notice",
    ]);
  });

  it("split at hyphens and slashes, and keep apostrophes inside a word", () => {
    expect(words("non-movant and/or Ass'n o'clock")).toEqual([
      "non",
      "movant",
      "and",
      "or",
      "Ass'n",
      "o'clock",
    ]);
  });

  it("skip numbers and anything with a digit", () => {
    expect(words("42 U.S.C. § 1983, Form 10-K, the 3rd day, 2d ed., A1 notes")).toEqual([
      "Form",
      "the",
      "day",
      "ed",
      "notes",
    ]);
  });

  it("skip web and email addresses", () => {
    expect(
      words("See https://example.com/a-b, www.haleortiz.example and dana@marrow.example now"),
    ).toEqual(["See", "and", "now"]);
  });

  it("skip dotted abbreviations and file names", () => {
    expect(words("e.g. i.e. U.S. N.D. Cal. memo.docx ok")).toEqual(["Cal", "ok"]);
  });

  it("skip acronyms in capitals, plural or possessive, and single letters", () => {
    expect(words("The LLC and two LLCs signed the LLC\u2019s NDA and the SEC's. Exhibit A, part b")).toEqual([
      "The",
      "and",
      "two",
      "signed",
      "the",
      "and",
      "the",
      "Exhibit",
      "part",
    ]);
  });

  it("skip roman numerals as a list counts them, and only then", () => {
    expect(words("(iv) clause iii. and xi) but mix and vi")).toEqual([
      "clause",
      "and",
      "but",
      "mix",
      "and",
      "vi",
    ]);
  });

  it("skip reporter citations whole", () => {
    expect(
      words(
        "Twombly, 550 U.S. 544, 127 S. Ct. 1955 (2007); Smith, 500 F.3d 100; Jones, 12 F. Supp. 2d 345; Doe, 45 Cal. Rptr. 3d 12.",
      ),
    ).toEqual(["Twombly", "Smith", "Jones", "Doe"]);
    // A capitalized word after a number is still checked when no page follows.
    expect(words("Clause 12 Severabilty applies")).toEqual(["Clause", "Severabilty", "applies"]);
  });

  it("find nothing in empty text or text that's all skipped", () => {
    expect(spellWords("")).toEqual([]);
    expect(spellWords("  12 § 3 — (ii) U.S.  ")).toEqual([]);
  });
});

describe("a word's forms", () => {
  it("are asked about with a plain apostrophe, and remembered whatever the case", () => {
    expect(spellForm("client’s")).toBe("client's");
    expect(spellKey("Okafor’s")).toBe("okafor's");
    expect(spellKey("OKAFOR")).toBe(spellKey("okafor"));
  });

  it("go into the firm's dictionary as one word of 1 to 64 characters", () => {
    expect(isFirmWord("Okafor")).toBe(true);
    expect(isFirmWord("  Okafor ")).toBe(true);
    expect(isFirmWord("x".repeat(64))).toBe(true);
    for (const bad of ["", "   ", "two words", "x".repeat(65)]) expect(isFirmWord(bad)).toBe(false);
  });
});

describe("the legal dictionary", () => {
  it("has at least 1,000 entries, none twice whatever the case", () => {
    expect(LEGAL_WORDS.length).toBeGreaterThanOrEqual(1000);
    const keys = LEGAL_WORDS.map((w) => w.toLowerCase());
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("has only words the tokenizer checks, each whole", () => {
    const unchecked = LEGAL_WORDS.filter((w) => {
      const found = spellWords(w);
      return found.length !== 1 || found[0]!.word !== w;
    });
    expect(unchecked).toEqual([]);
  });

  it("has no possessives: the checker takes a word's when it takes the word", () => {
    expect(LEGAL_WORDS.filter((w) => /['’]s$/u.test(w))).toEqual([]);
  });

  it("has Latin, terms of art and court abbreviations", () => {
    for (const w of ["judicata", "certiorari", "champerty", "Bankr", "Rptr", "App'x", "Twombly"])
      expect(LEGAL_WORDS).toContain(w);
  });
});
