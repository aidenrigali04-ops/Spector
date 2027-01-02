import { describe, expect, it } from "vitest";
import { quotedWordCount, sourceWords } from "./source-words";

describe("sourceWords", () => {
  const source = "It held that  the “duty of care”\nis owed—always—to passengers (see § 2.1), who are unable to pay $4.50.";

  it("gives the words as the source prints them, whatever the spacing, quotes or dashes of the copy", () => {
    expect(sourceWords(source, 'The "duty of care" is owed-always-to passengers')).toBe("the “duty of care” is owed—always—to passengers");
    expect(sourceWords(source, "[T]he “duty of care”")).toBe("the “duty of care”");
    expect(sourceWords(source, "(see § 2.1), who")).toBe("(see § 2.1), who");
    expect(sourceWords(source, "pay $4.50.")).toBe("pay $4.50.");
  });

  it("counts whole words only, so a copy can't turn a word into its opposite", () => {
    expect(sourceWords(source, "able to pay")).toBeNull();
    expect(sourceWords(source, "to pass")).toBeNull();
    expect(sourceWords("Smith était là", "tait là")).toBeNull();
    expect(sourceWords(source, "$4.5")).toBeNull();
  });

  it("holds the copy to the source's words and, unless told otherwise, their capitals", () => {
    expect(sourceWords(source, "the duty of care")).toBeNull();
    expect(sourceWords(source, "to Passengers")).toBeNull();
    expect(sourceWords(source, "to Passengers", { anyCase: true })).toBe("to passengers");
  });

  it("finds nothing for a copy with no words in it", () => {
    for (const quote of ["", "  ", "…", "(", '"']) expect(sourceWords(source, quote)).toBeNull();
  });
});

describe("quotedWordCount", () => {
  it("counts runs with a letter or a figure", () => {
    expect(quotedWordCount("the claim — is § 2 dismissed.")).toBe(5);
    expect(quotedWordCount(" … ")).toBe(0);
  });
});

describe("a source that breaks words over two lines (a slip opinion's text, seen live 2027-01-02)", () => {
  const SOURCE = "the Court has been “reluctant” to recognize rights that are not men-\ntioned in the Constitution. The Act satisfies rational-\nbasis review.";

  it("finds a word the source broke with a hyphen, and shows it whole", () => {
    expect(sourceWords(SOURCE, "rights that are not mentioned in the Constitution")).toBe("rights that are not mentioned in the Constitution");
  });

  it("keeps the hyphen of a compound that broke at its own hyphen", () => {
    expect(sourceWords(SOURCE, "satisfies rational-basis review")).toBe("satisfies rational-basis review");
  });

  it("still wants whole words, and a hyphen the source does not have is not invented", () => {
    expect(sourceWords(SOURCE, "tioned in the Constitution")).toBeNull();
    expect(sourceWords("not mentioned in the text", "not men-tioned in the text")).toBeNull();
    expect(sourceWords("a well-known rule", "a wellknown rule")).toBeNull();
  });
});
