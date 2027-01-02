import { describe, expect, it } from "vitest";
import { caseNameBefore, citationContext, claimAfterLeadIn, explainedClaim } from "../src/citecheck/context";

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

describe("caseNameBefore", () => {
  /** The name read before the citation's core (`core` is found in `doc`). */
  const nameOf = (doc: string, core: string) => caseNameBefore(doc, doc.indexOf(core))?.name ?? null;

  it("fix 2: keeps an apostrophe inside a party's name", () => {
    expect(nameOf("A claim is made here. New Jersey Civil Service Ass'n v. State, 88 N.J. 605 (1982).", "88 N.J.")).toBe(
      "New Jersey Civil Service Ass'n v. State",
    );
    expect(nameOf("Another claim here. Tyler's Executors v. Winslow, 15 Ohio St. 364 (1864).", "15 Ohio")).toBe(
      "Tyler's Executors v. Winslow",
    );
    expect(nameOf("The rule is old. Comm'r v. O'Brien, 1 U.S. 1 (1990).", "1 U.S.")).toBe("Comm'r v. O'Brien");
  });

  it("fix 3: starts at the plaintiff when a capitalised phrase ends the sentence before it", () => {
    const doc =
      "The applicant must show attachment to the principles of the Constitution required by the Naturalization Act. United States v. Schwimmer, 279 U.S. 644 (1929).";
    expect(nameOf(doc, "279 U.S.")).toBe("United States v. Schwimmer");
    expect(caseNameBefore(doc, doc.indexOf("279 U.S."))?.start).toBe(doc.indexOf("United States"));
  });

  it("fix 4: keeps an ampersand and ex rel. inside a name", () => {
    expect(nameOf("A claim is made here. Aspen Mining & Smelting Co. v. Billings, 150 U.S. 31 (1893).", "150 U.S.")).toBe(
      "Aspen Mining & Smelting Co. v. Billings",
    );
    expect(nameOf("A claim is made here. People ex rel. Crook v. Wells, 179 N.Y. 257 (1904).", "179 N.Y.")).toBe(
      "People ex rel. Crook v. Wells",
    );
    expect(
      nameOf(
        "A claim is made here. United States ex rel. Kansas City Southern Railway Co. v. Interstate Commerce Commission, 252 U.S. 178 (1920).",
        "252 U.S.",
      ),
    ).toBe("United States ex rel. Kansas City Southern Railway Co. v. Interstate Commerce Commission");
    expect(
      nameOf("A claim is made here. Toledo, St. Louis & Kansas City Railroad v. Cline, 135 Ill. 41 (1890).", "135 Ill."),
    ).toBe("Toledo, St. Louis & Kansas City Railroad v. Cline");
    expect(nameOf("A claim is made here. Chevron U.S.A. Inc. v. NRDC, Inc., 467 U.S. 837 (1984).", "467 U.S.")).toBe(
      "Chevron U.S.A. Inc. v. NRDC, Inc.",
    );
    expect(nameOf("A claim is made here. Warner Bros. Pictures v. Smith, 1 U.S. 1 (1990).", "1 U.S.")).toBe(
      "Warner Bros. Pictures v. Smith",
    );
    expect(nameOf("A claim is made here. 21st Century Financial Services, L.L.C. v. Manchester Bank, 747 F.3d 331 (2014).", "747 F.3d")).toBe(
      "21st Century Financial Services, L.L.C. v. Manchester Bank",
    );
    expect(nameOf("A claim is made here. Citizens Committee against Interstate Route 675 v. Lewis, 542 F. Supp. 496 (1982).", "542 F.")).toBe(
      "Citizens Committee against Interstate Route 675 v. Lewis",
    );
  });

  it("fix 5: a name that holds quotation marks is one name", () => {
    const doc =
      'Its judgment must be reversed as founded on an error. A Book Named "John Cleland\'s Memoirs of a Woman of Pleasure" v. Attorney General of Massachusetts, 383 U.S. 413 (1966).';
    expect(nameOf(doc, "383 U.S.")).toBe(
      'A Book Named "John Cleland\'s Memoirs of a Woman of Pleasure" v. Attorney General of Massachusetts',
    );
  });

  it("does not take a signal, a lead-in, a clause or an earlier citation for part of the name", () => {
    expect(nameOf("See Brown v. Board of Education, 347 U.S. 483 (1954).", "347 U.S.")).toBe("Brown v. Board of Education");
    expect(nameOf("See also Brown v. Board of Education, 347 U.S. 483 (1954).", "347 U.S.")).toBe("Brown v. Board of Education");
    expect(nameOf("In Brown v. Board of Education, 347 U.S. 483 (1954), the Court held.", "347 U.S.")).toBe(
      "Brown v. Board of Education",
    );
    expect(nameOf("Moreover, Smith v. Jones, 1 U.S. 1 (1990).", "1 U.S.")).toBe("Smith v. Jones");
    expect(nameOf("Accordingly, Smith v. Jones, 1 U.S. 1 (1990).", "1 U.S.")).toBe("Smith v. Jones");
    expect(nameOf("The rule is that the court held for Smith v. Jones, 1 U.S. 1 (1990).", "1 U.S.")).toBe("Smith v. Jones");
    expect(nameOf("That is the law (see Smith v. Jones, 1 U.S. 1 (1990)).", "1 U.S.")).toBe("Smith v. Jones");
    expect(nameOf("It was so held in United States v. Smith, 1 U.S. 1 (1990); see also Doe v. Roe, 2 U.S. 2 (1991).", "2 U.S.")).toBe(
      "Doe v. Roe",
    );
    expect(nameOf("Smith v. Jones, 1 U.S. 1 (1990), Doe v. Roe, 2 U.S. 2 (1991).", "2 U.S.")).toBe("Doe v. Roe");
    // A quotation before the name is a quotation, not the name.
    expect(
      nameOf('The agent was bound by the "law of the State of New York" Gypsum Contractors, Inc. v. American Surety Co., 37 N.J. 315 (1962).', "37 N.J."),
    ).toBe("Gypsum Contractors, Inc. v. American Surety Co.");
    expect(nameOf('The Plaintiff said so. "It was the Plaintiff" Hill v. HOM/ADE Foods, Inc., 136 F. Supp. 2d 605 (2001).', "136 F.")).toBe(
      "Hill v. HOM/ADE Foods, Inc.",
    );
  });

  it("returns null when the text before the citation is not `A v. B,`", () => {
    expect(nameOf("It was held in re Gault, 387 U.S. 1 (1967).", "387 U.S.")).toBeNull();
    expect(nameOf("Claim text here. Brown v. Board of Education, 347 U.S. 483, 74 S. Ct. 686 (1954).", "74 S. Ct.")).toBeNull();
    expect(nameOf("Claim text here. Brown v. Board of Education (Brown I), 347 U.S. 483 (1954).", "347 U.S.")).toBeNull();
    expect(nameOf("1 U.S. 1.", "1 U.S.")).toBeNull();
  });
});

describe("caseNameBefore: R41", () => {
  const nameOf = (doc: string, core: string) => caseNameBefore(doc, doc.indexOf(core))?.name ?? null;

  it("drops a sentence-opening run before the plaintiff", () => {
    for (const [doc, expected] of [
      ["The Court in Brown v. Board of Education, 347 U.S. 483 (1954), held it.", "Brown v. Board of Education"],
      ["The Ninth Circuit in Roe v. Wade, 410 U.S. 113 (1973), held it.", "Roe v. Wade"],
      ["Justice Blackmun in Roe v. Wade, 410 U.S. 113 (1973), wrote it.", "Roe v. Wade"],
      ["According to Roe v. Wade, 410 U.S. 113 (1973), it is so.", "Roe v. Wade"],
      ["Contrary to Roe v. Wade, 410 U.S. 113 (1973), it is so.", "Roe v. Wade"],
      ["Relying on Roe v. Wade, 410 U.S. 113 (1973), it is so.", "Roe v. Wade"],
      ["Pursuant to Roe v. Wade, 410 U.S. 113 (1973), it is so.", "Roe v. Wade"],
      ["Importantly Roe v. Wade, 410 U.S. 113 (1973), it is so.", "Roe v. Wade"],
      ["Reversed in Roe v. Wade, 410 U.S. 113 (1973), it is so.", "Roe v. Wade"],
    ] as const) {
      expect(nameOf(doc, "410 U.S.") ?? nameOf(doc, "347 U.S.")).toBe(expected);
    }
  });

  it("keeps a lowercase word that belongs to the name, and a name that begins with an adverb-like word", () => {
    expect(nameOf("Claim here. Opals on Ice Lingerie v. Body Lines Inc., 320 F.3d 362 (2003).", "320 F.3d")).toBe(
      "Opals on Ice Lingerie v. Body Lines Inc.",
    );
    expect(nameOf("Claim here. First National Bank v. Smith, 1 U.S. 1 (1990).", "1 U.S.")).toBe("First National Bank v. Smith");
  });

  it("ends the second party at the first clause break, and then reads no name", () => {
    expect(nameOf("In Roe v. Wade, the court held that X applies. 410 U.S. 113 (1973).", "410 U.S.")).toBeNull();
    expect(nameOf("Brown v. Board of Education controls. 347 U.S. 483 (1954).", "347 U.S.")).toBeNull();
    expect(nameOf("In Roe v. Wade, the court held that X applies, 410 U.S. 113 (1973).", "410 U.S.")).toBeNull();
    expect(nameOf("Smith v. Jones also, 410 U.S. 113 (1973).", "410 U.S.")).toBeNull();
  });

  it("reads no v. name when the citation is In re or Ex parte", () => {
    expect(nameOf("The court in Smith v. Jones also relied on In re Gault, 387 U.S. 1 (1967).", "387 U.S.")).toBeNull();
    expect(nameOf("The court in Smith v. Jones relied on Ex parte Wisner, 203 U.S. 449 (1906).", "203 U.S.")).toBeNull();
  });
});

describe("caseNameBefore: openers with a lowercase word inside (R41a)", () => {
  const nameOf = (doc: string) => caseNameBefore(doc, doc.indexOf("410 U.S."))?.name ?? null;

  it("drops an opener that holds an institution or role noun", () => {
    for (const lead of [
      "The Court of Appeals in",
      "The Court of Appeals for the Ninth Circuit in",
      "The State Legislature in",
      "The majority in",
      "The Government relies on",
      "Judge Smith in",
    ]) {
      const doc = `The rule is clear. ${lead} Roe v. Wade, 410 U.S. 113 (1973), supports this.`;
      // "relies" is a lowercase verb, so that name starts after it by itself.
      expect(nameOf(doc), lead).toBe("Roe v. Wade");
    }
  });

  it("keeps a party that merely has a preposition inside it", () => {
    expect(nameOf("The rule is clear. Bank in Illinois v. Smith, 410 U.S. 113 (1973).")).toBe("Bank in Illinois v. Smith");
    expect(nameOf("The rule is clear. Opals on Ice Lingerie v. Smith, 410 U.S. 113 (1973).")).toBe("Opals on Ice Lingerie v. Smith");
  });

  it("drops a leading lead-in word, but never leaves only a generic word", () => {
    expect(nameOf("The rule is clear. Moreover Roe v. Wade, 410 U.S. 113 (1973).")).toBe("Roe v. Wade");
    expect(nameOf("The rule is clear. Rejecting Roe v. Wade, 410 U.S. 113 (1973).")).toBe("Roe v. Wade");
    expect(nameOf("The rule is clear. Reading Co. v. Wade, 410 U.S. 113 (1973).")).toBe("Reading Co. v. Wade");
    expect(nameOf("The rule is clear. First National Bank v. Wade, 410 U.S. 113 (1973).")).toBe("First National Bank v. Wade");
  });
});

describe("a claim written after its citation's lead-in (seen live, 2027-01-01: a misquote of Brown went unchecked)", () => {
  const AFTER = `, the Court held that "separate educational facilities are inherently unfair." The period was tolled.`;

  it("reads the claim and its quotation from what follows `In Brown, ..., `", () => {
    expect(claimAfterLeadIn("In", AFTER, 4)).toEqual({
      proposition: `the Court held that "separate educational facilities are inherently unfair."`,
      quotedText: "separate educational facilities are inherently unfair.",
    });
    expect(claimAfterLeadIn(null, AFTER, 4)?.quotedText).toBe("separate educational facilities are inherently unfair.");
    // A longer run-up that ends by leading into the citation is not the claim either.
    expect(claimAfterLeadIn("As the Supreme Court explained in", AFTER, 4)?.proposition).toContain("the Court held");
  });

  it("leaves a claim stated before the citation alone", () => {
    expect(claimAfterLeadIn("Segregation in public schools is inherently unequal.", AFTER, 4)).toBeNull();
  });

  it("does not take history, a second authority, a pin or a few words for a claim", () => {
    for (const after of [
      ", aff'd on other grounds by the court of appeals last year.",
      ", and the cases that follow it in this circuit.",
      ", cert. denied without any recorded dissent at all.",
      ", 495, where the Court says so in plain terms.",
      ", which held.",
      " the Court held that schools must integrate now.",
      ". The Court held that schools must integrate now.",
    ])
      expect(claimAfterLeadIn("In", after, 4), after).toBeNull();
  });
});

describe("a quotation borrowed past another citation", () => {
  it("stays with the citation it is written beside", () => {
    const first = "Bell Atl. Corp. v. Twombly, 550 U.S. 544, 570 (2007)";
    const second = "Roe v. Wade, 410 U.S. 113 (1973)";
    const written = `A complaint must state "a claim to relief that is plausible on its face." ${first}. See also ${second}.`;
    expect(citationContext(written, span(written, first)).quotedText).toBe("a claim to relief that is plausible on its face.");
    // As `findCitations` hands it over: every other citation blanked out.
    const doc = written.replace(first, " ".repeat(first.length));
    const borrowed = citationContext(doc, span(doc, second));
    expect(borrowed.proposition).toContain("A complaint must state");
    expect(borrowed.quotedText).toBeNull();
  });
});

describe("a citation's own explanation of its case (seen live, 2027-01-02: Roe judged against Twombly's sentence)", () => {
  it("is the claim, with any quotation in it", () => {
    expect(explainedClaim("recognizing a constitutional right to abortion", 4)).toEqual({ proposition: "recognizing a constitutional right to abortion", quotedText: null });
    expect(explainedClaim('holding that notice is enough when it "tells the seller what is wrong"', 4)?.quotedText).toBe("tells the seller what is wrong");
  });

  it("is not a note of where words came from, how the court sat, who wrote, or a word or two", () => {
    for (const body of [undefined, "", "en banc", "per curiam", "quoting Smith v. Jones on the same point of law", "citing the cases that follow this rule", "internal quotation marks and citations omitted", "emphasis added by the court below", "Scalia, J., dissenting from the judgment", "Roberts, C.J., concurring in the judgment only", "cleaned up", "same"])
      expect(explainedClaim(body, 4), String(body)).toBeNull();
  });

  it("is told when the claim before was borrowed past another citation, and not otherwise", () => {
    const first = "Bell Atl. Corp. v. Twombly, 550 U.S. 544, 570 (2007)";
    const second = "Roe v. Wade, 410 U.S. 113 (1973)";
    const written = `A complaint must state a claim that is plausible. ${first}. See also ${second}.`;
    const doc = written.replace(first, " ".repeat(first.length));
    const told: { pastCitation?: boolean } = {};
    citationContext(doc, span(doc, second), told);
    expect(told.pastCitation).toBe(true);
    const own: { pastCitation?: boolean } = {};
    citationContext(written, span(written, first), own);
    expect(own.pastCitation).toBe(false);
    const alone = `Abortion was held a constitutional right. See also ${second}.`;
    const single: { pastCitation?: boolean } = {};
    citationContext(alone, span(alone, second), single);
    expect(single.pastCitation).toBe(false);
  });
});

describe("a party name written with Bluebook abbreviations stays whole (found 2027-01-01: the claim before `Bell Atl. Corp. v. Twombly` was lost)", () => {
  it.each([
    ["Bell Atl. Corp. v. Twombly", "Bell Atl. Corp. v. Twombly"],
    ["Gen. Motors Corp. v. Smith", "Gen. Motors Corp. v. Smith"],
    ["Pac. Gas & Elec. Co. v. Jones", "Pac. Gas & Elec. Co. v. Jones"],
  ])("%s", (name, expected) => {
    const doc = `A complaint must state a claim that is plausible on its face. ${name}, 550 U.S. 544 (2007).`;
    const at = doc.indexOf("550 U.S.");
    expect(caseNameBefore(doc, at)?.name).toBe(expected);
  });

  it("a lowercase word that ends a sentence still ends it", () => {
    const doc = "That is where I am. Smith v. Jones, 550 U.S. 544 (2007).";
    expect(caseNameBefore(doc, doc.indexOf("550 U.S."))?.name).toBe("Smith v. Jones");
  });
});
