import { describe, expect, it } from "vitest";
import { citationContext } from "../src/citecheck/context";

/** Span of the first occurrence of `cite` in `doc`, as the extractor's `full_span` would report it. */
function span(doc: string, cite: string) {
  const start = doc.indexOf(cite);
  if (start < 0) throw new Error(`fixture: ${cite} not in doc`);
  return { start, end: start + cite.length };
}

describe("citationContext", () => {
  it("uses the previous sentence when the citation is its own sentence", () => {
    const cite = "Brown v. Bd. of Educ., 347 U.S. 483, 495 (1954)";
    const doc = `Segregation in public schools is inherently unequal. ${cite}.`;
    expect(citationContext(doc, span(doc, cite))).toEqual({
      proposition: "Segregation in public schools is inherently unequal.",
      quotedText: null,
    });
  });

  it("extracts the last quoted span from the proposition", () => {
    const doc = `The Court held that "separate educational facilities are inherently unequal." Brown, 347 U.S. at 495.`;
    const ctx = citationContext(doc, span(doc, "Brown, 347 U.S. at 495"));
    expect(ctx.quotedText).toBe("separate educational facilities are inherently unequal.");
    expect(ctx.proposition).toBe(
      `The Court held that "separate educational facilities are inherently unequal."`,
    );
  });

  it("extracts curly-quoted spans and prefers the last quote", () => {
    const doc = `Courts say “first thing” and later “second thing” applies. See Foo v. Bar, 1 U.S. 1 (1900).`;
    const ctx = citationContext(doc, span(doc, "Foo v. Bar, 1 U.S. 1 (1900)"));
    expect(ctx.quotedText).toBe("second thing");
  });

  it("strips a leading signal in a citation sentence", () => {
    const doc = `Segregation is unequal. See Brown v. Bd. of Educ., 347 U.S. 483 (1954).`;
    expect(citationContext(doc, span(doc, "Brown v. Bd. of Educ., 347 U.S. 483 (1954)")).proposition).toBe(
      "Segregation is unequal.",
    );
    const doc2 = `Segregation is unequal. See also Brown v. Bd. of Educ., 347 U.S. 483 (1954).`;
    expect(citationContext(doc2, span(doc2, "Brown v. Bd. of Educ., 347 U.S. 483 (1954)")).proposition).toBe(
      "Segregation is unequal.",
    );
    const doc3 = `Segregation is unequal. Cf. Brown v. Bd. of Educ., 347 U.S. 483 (1954).`;
    expect(citationContext(doc3, span(doc3, "Brown v. Bd. of Educ., 347 U.S. 483 (1954)")).proposition).toBe(
      "Segregation is unequal.",
    );
  });

  it("strips a signal that follows the proposition inside the same sentence", () => {
    const doc = `Segregation is unequal, see Brown v. Bd. of Educ., 347 U.S. 483 (1954).`;
    expect(citationContext(doc, span(doc, "Brown v. Bd. of Educ., 347 U.S. 483 (1954)")).proposition).toBe(
      "Segregation is unequal",
    );
  });

  it("does not split sentences at reporter abbreviations", () => {
    const doc =
      "Under Smith v. Jones Co., the U.S. Supreme Court and the 1st Cir. Ct. App. held that segregation is unequal. " +
      "Brown v. Bd. of Educ., 347 U.S. 483, 495 (1954).";
    const ctx = citationContext(doc, span(doc, "Brown v. Bd. of Educ., 347 U.S. 483, 495 (1954)"));
    expect(ctx.proposition).toBe(
      "Under Smith v. Jones Co., the U.S. Supreme Court and the 1st Cir. Ct. App. held that segregation is unequal.",
    );
  });

  it("keeps abbreviations inside the sentence that holds the citation", () => {
    const doc = "The U.S. Supreme Court held that schools may not segregate. See Brown, 347 U.S. at 495.";
    const ctx = citationContext(doc, span(doc, "Brown, 347 U.S. at 495"));
    expect(ctx.proposition).toBe("The U.S. Supreme Court held that schools may not segregate.");
  });

  it("uses the text before the citation within its own sentence", () => {
    const doc = `Earlier sentence here. Schools may not segregate by race, Brown v. Bd. of Educ., 347 U.S. 483 (1954).`;
    const ctx = citationContext(doc, span(doc, "Brown v. Bd. of Educ., 347 U.S. 483 (1954)"));
    expect(ctx.proposition).toBe("Schools may not segregate by race,");
  });

  it("skips earlier citation sentences when resolving a proposition for an Id. cite", () => {
    const doc = `Segregation is unequal. Brown, 347 U.S. at 495. Id. at 496.`;
    expect(citationContext(doc, span(doc, "Id. at 496")).proposition).toBe("Segregation is unequal.");
    const doc2 = `Segregation is unequal. Brown v. Bd. of Educ., 347 U.S. 483, 495 (1954). Id.`;
    expect(citationContext(doc2, span(doc2, "Id.")).proposition).toBe("Segregation is unequal.");
  });

  it("keeps a multi-sentence straight-quoted passage whole", () => {
    const doc = `The Court explained: "First sentence here. Second sentence here." Brown, 347 U.S. at 495.`;
    expect(citationContext(doc, span(doc, "Brown, 347 U.S. at 495"))).toEqual({
      proposition: `The Court explained: "First sentence here. Second sentence here."`,
      quotedText: "First sentence here. Second sentence here.",
    });
  });

  it("keeps a multi-sentence curly-quoted passage whole", () => {
    const doc = `The Court explained: “First sentence here. Second sentence here?” Brown, 347 U.S. at 495.`;
    expect(citationContext(doc, span(doc, "Brown, 347 U.S. at 495"))).toEqual({
      proposition: `The Court explained: “First sentence here. Second sentence here?”`,
      quotedText: "First sentence here. Second sentence here?",
    });
  });

  it("is not swallowed by a stray opening quote earlier in the paragraph", () => {
    const doc = `He said "hello and left. Schools may not segregate by race. Brown, 347 U.S. at 495.`;
    expect(citationContext(doc, span(doc, "Brown, 347 U.S. at 495"))).toEqual({
      proposition: "Schools may not segregate by race.",
      quotedText: null,
    });
    const curly = `He said “hello and left. Schools may not segregate by race. Brown, 347 U.S. at 495.`;
    expect(citationContext(curly, span(curly, "Brown, 347 U.S. at 495")).proposition).toBe(
      "Schools may not segregate by race.",
    );
  });

  it("lets a real quotation win over an earlier stray opener", () => {
    const doc = `He said "hello. The Court explained: "First here. Second here." Brown, 347 U.S. at 495.`;
    expect(citationContext(doc, span(doc, "Brown, 347 U.S. at 495")).quotedText).toBe(
      "First here. Second here.",
    );
  });

  it("treats a quotation that never closes before a blank line as unbalanced", () => {
    const doc = `Intro "open quote never closed.\n\nSchools may not segregate. Brown, 347 U.S. at 495.`;
    expect(citationContext(doc, span(doc, "Brown, 347 U.S. at 495")).proposition).toBe(
      "Schools may not segregate.",
    );
  });

  it("returns nulls when nothing precedes the citation", () => {
    const doc = "Brown v. Bd. of Educ., 347 U.S. 483 (1954).";
    expect(citationContext(doc, span(doc, "Brown"))).toEqual({ proposition: null, quotedText: null });
  });

  it("collapses line wraps so wrapped text still reads as one sentence", () => {
    const doc = "The Court held\nthat schools may not\nsegregate. Brown, 347 U.S. at 495.";
    expect(citationContext(doc, span(doc, "Brown, 347 U.S. at 495")).proposition).toBe(
      "The Court held that schools may not segregate.",
    );
  });
});
